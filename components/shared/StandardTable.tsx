import {
  type Table as TanStackTable,
  type ColumnDef,
  type ColumnFiltersState,
  type ColumnOrderState,
  type ColumnSizingState,
  type ColumnVisibilityState,
  columnFilteringFeature,
  columnOrderingFeature,
  columnResizingFeature,
  columnSizingFeature,
  columnVisibilityFeature,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  functionalUpdate,
  type PaginationState,
  rowPaginationFeature,
  rowSortingFeature,
  type SortingState,
  type Column as TanStackColumn,
  tableFeatures,
  type Updater,
  useTable,
} from '@tanstack/react-table';
import { flexRender } from '@tanstack/react-table/flex-render';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Ellipsis,
  FilterX,
  Funnel,
  GripVertical,
  Lightbulb,
  MoveHorizontal,
  Star,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  Children,
  type ComponentProps,
  type CSSProperties,
  createContext,
  Fragment,
  isValidElement,
  type ReactNode,
  type Ref,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useAction } from '@/contexts/actionContext';
import {
  CurrentUserIdContext,
  ViewRoleContext,
  viewStorageScope,
} from '../../contexts/currentUserIdContext';
import { DensityContext } from '../../contexts/densityContext';
import { TablePageSizeContext } from '../../contexts/tablePageSizeContext';
import { useLatestRef } from '../../hooks/useLatestRef';
import { ApiError } from '../../services/api/client';
import { viewCreation } from '../../services/api/viewCreation';
import { type SavedViewAccess, type SavedViewDto, viewsApi } from '../../services/api/views';
import { readTextFromClipboard, writeTextToClipboard } from '../../utils/clipboard';
import { downloadCsv } from '../../utils/csv';
import { getLocalDateString } from '../../utils/date';
import { isTablePageSize, TABLE_PAGE_SIZES, type TablePageSize } from '../../utils/tablePageSize';
import { Button } from '../ui/button';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from '../ui/context-menu';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { Empty, EmptyHeader, EmptyTitle } from '../ui/empty';
import { Field, FieldError, FieldLabel } from '../ui/field';
import { Input } from '../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { Textarea } from '../ui/textarea';
import AutoFitMeasure, { type AutoFitSample } from './AutoFitMeasure';
import {
  type CustomView,
  computeViewApplication,
  type DropPosition,
  decodeLegacyFilterValue,
  type FilterState,
  filterStatesEqual,
  generateViewId,
  getDirectionalDropPosition,
  IMPORT_PAYLOAD_MAX_BYTES,
  isValidImportedView,
  type LegacyFilterColumnAlias,
  moveByDelta,
  normalizeColumnOrder,
  parseColumnOrder,
  parseFilterState,
  parseSortState,
  parseStoredViews,
  reorderDropAbove,
  reorderRelative,
  type SortState,
} from './customViewHelpers';
import CustomViewModal from './CustomViewModal';
import Modal from './Modal';
import {
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalDescription,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from './ModalLayout';
import ShareViewModal from './ShareViewModal';
import { TABLE_CONTROL_BUTTON_CLASSNAME } from './tableControlStyles';
import ViewOwnerAvatar from './ViewOwnerAvatar';

const standardTableFeatures = tableFeatures({
  columnFilteringFeature,
  columnOrderingFeature,
  columnSizingFeature,
  columnResizingFeature,
  columnVisibilityFeature,
  rowPaginationFeature,
  rowSortingFeature,
  filteredRowModel: createFilteredRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  sortedRowModel: createSortedRowModel(),
});

type StandardTableFeatures = typeof standardTableFeatures;

const STORAGE_SUFFIX = {
  rows: 'rows',
  fontSize: 'fontsize',
  colWidths: 'colwidths',
  filters: 'filters',
  customViews: 'customviews',
  activeView: 'activeview',
  defaultView: 'defaultview',
} as const;
type StorageSuffix = (typeof STORAGE_SUFFIX)[keyof typeof STORAGE_SUFFIX];

// Keep in sync with the `h-11` Tailwind class on padding rows (1rem*2.75 = 44px).
// Reserved height of empty-state cell = minBodyRows × this constant.
const BODY_ROW_HEIGHT_PX = 44;

const getSelectedFilterValues = <TData extends object>(
  column: TanStackColumn<StandardTableFeatures, TData, unknown>,
) => {
  const filterValue = column.getFilterValue();
  if (Array.isArray(filterValue)) return filterValue as string[];
  if (typeof filterValue === 'string') return [filterValue];
  return [];
};

const getElementLike = (node: ReactNode) => {
  if (isValidElement(node))
    return { type: node.type, props: node.props as Record<string, unknown> };
  if (typeof node === 'object' && node !== null && 'props' in node) {
    return node as { type?: unknown; props: Record<string, unknown> };
  }
  return null;
};

const getNodeText = (node: ReactNode): string => {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(getNodeText).join(' ').trim();
  const element = getElementLike(node);
  if (element) return getNodeText(element.props.children as ReactNode);
  return '';
};

const isQuickViewActionElement = (element: ReturnType<typeof getElementLike>): boolean =>
  Boolean(
    element &&
    Object.hasOwn(element.props, 'href') &&
    typeof element.props.label === 'string' &&
    typeof element.props.disabledLabel === 'string',
  );

const findActionNode = (node: ReactNode): ReactNode | null => {
  if (node === null || node === undefined || typeof node === 'boolean') return null;
  if (typeof node === 'string' || typeof node === 'number') return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const actionNode = findActionNode(child);
      if (actionNode) return actionNode;
    }
    return null;
  }
  const element = getElementLike(node);
  if (!element) return null;
  if (element.props.asChild === true) {
    for (const child of Children.toArray(element.props.children as ReactNode)) {
      const actionNode = findActionNode(child);
      if (actionNode) return actionNode;
    }
  }
  if (
    isQuickViewActionElement(element) ||
    (typeof element.type === 'string' && element.type === 'button') ||
    (typeof element.type === 'string' && element.type === 'a') ||
    element.props.type === 'button' ||
    typeof element.props.href === 'string' ||
    typeof element.props.onClick === 'function'
  ) {
    return node;
  }

  for (const child of Children.toArray(element.props.children as ReactNode)) {
    const actionNode = findActionNode(child);
    if (actionNode) return actionNode;
  }
  return null;
};

const collectClassNames = (node: ReactNode): string => {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (Array.isArray(node)) return node.map(collectClassNames).join(' ');
  const element = getElementLike(node);
  if (!element) return '';
  const props = element.props as { className?: unknown; children?: ReactNode };
  return [
    typeof props.className === 'string' ? props.className : '',
    collectClassNames(props.children),
  ]
    .filter(Boolean)
    .join(' ');
};

const getActionIconClassName = (node: ReactNode) => {
  const classNames = collectClassNames(node);
  if (classNames.includes('fa-trash')) return 'text-destructive';
  if (classNames.includes('fa-ban')) return 'text-amber-600';
  if (classNames.includes('fa-rotate-left')) return 'text-primary';
  if (classNames.includes('fa-pen')) return 'text-blue-500';
  return 'text-muted-foreground';
};

const hasActionMenuItems = (node: ReactNode): boolean => {
  const visit = (current: ReactNode): boolean => {
    if (current === null || current === undefined || typeof current === 'boolean') return false;
    if (typeof current === 'string' || typeof current === 'number') return false;
    if (Array.isArray(current)) return current.some(visit);

    const element = getElementLike(current);
    if (!element) return false;

    const props = element.props as {
      children?: ReactNode | (() => ReactNode);
      disabledLabel?: ReactNode;
      href?: unknown;
      label?: ReactNode;
      onClick?: unknown;
      type?: unknown;
    };

    if (props.label !== undefined && typeof props.children === 'function') return true;

    if (
      isQuickViewActionElement(element) ||
      (typeof element.type === 'string' && element.type === 'button') ||
      (typeof element.type === 'string' && element.type === 'a') ||
      props.type === 'button' ||
      typeof props.href === 'string' ||
      typeof props.onClick === 'function'
    ) {
      return true;
    }

    return Children.toArray(props.children as ReactNode).some(visit);
  };

  return visit(node);
};

interface HeaderFilterProps<T extends object> {
  column: TanStackColumn<StandardTableFeatures, T, unknown>;
  sourceColumn: Column<T>;
  options: string[];
  filterSearch: string;
  t: (key: string) => string;
  onFilterSearchChange: (columnId: string, value: string) => void;
  onFilterSearchClose: (columnId: string) => void;
  onResetPage: () => void;
}

const HeaderFilter = <T extends object>({
  column,
  sourceColumn,
  options,
  filterSearch,
  t,
  onFilterSearchChange,
  onFilterSearchClose,
  onResetPage,
}: HeaderFilterProps<T>) => {
  if (!column.getCanFilter()) return null;
  const selectedValues = getSelectedFilterValues(column);
  // Mirror matchesFilter: labels ignore case, explicit keys are exact.
  const selectionKey = (value: string) => (sourceColumn.filterKeys ? value : value.toLowerCase());
  const selectedValueSet = new Set(selectedValues.map(selectionKey));
  const hasFilter = selectedValues.length > 0;
  const normalizedFilterSearch = filterSearch.trim().toLocaleLowerCase();
  const visibleOptions = normalizedFilterSearch
    ? options.filter((option) =>
        (option || t('table.empty')).toLocaleLowerCase().includes(normalizedFilterSearch),
      )
    : options;

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open || !filterSearch) return;
        onFilterSearchClose(column.id);
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant={hasFilter ? 'secondary' : 'ghost'}
          size="icon-xs"
          aria-label={`${t('table.filters')} ${sourceColumn.header}`}
          onClick={(event) => event.stopPropagation()}
          className="size-6 rounded-lg"
        >
          <Funnel className="size-3" aria-hidden="true" />
          {hasFilter && <span className="sr-only">{selectedValues.length}</span>}
        </Button>
      </DropdownMenuTrigger>
      <StandardTableDropdownMenuContent
        align="start"
        className="w-64"
        onClick={(event) => event.stopPropagation()}
      >
        <DropdownMenuLabel className="text-xs">{sourceColumn.header}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <div className="p-1">
          <Input
            type="search"
            value={filterSearch}
            onChange={(event) => onFilterSearchChange(column.id, event.target.value)}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
            placeholder={t('table.search')}
            aria-label={`${t('table.search')} ${sourceColumn.header}`}
            className="h-8 text-xs"
          />
        </div>
        <div className="max-h-64 overflow-y-auto">
          {visibleOptions.length > 0 ? (
            visibleOptions.map((option) => {
              const key = sourceColumn.filterKeys?.get(option) ?? option;
              const normalizedKey = selectionKey(key);
              const checked = selectedValueSet.has(normalizedKey);
              return (
                <DropdownMenuCheckboxItem
                  key={key || '__empty__'}
                  checked={checked}
                  onSelect={(event) => {
                    event.preventDefault();
                    const next = checked
                      ? selectedValues.filter((value) => selectionKey(value) !== normalizedKey)
                      : [...selectedValues, key];
                    column.setFilterValue(next.length > 0 ? next : undefined);
                    onResetPage();
                  }}
                  className="text-xs"
                >
                  <span className="truncate">{option || t('table.empty')}</span>
                </DropdownMenuCheckboxItem>
              );
            })
          ) : (
            <DropdownMenuItem disabled className="text-xs">
              {t('table.noResults')}
            </DropdownMenuItem>
          )}
        </div>
        {hasFilter && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={(event) => {
                event.preventDefault();
                column.setFilterValue(undefined);
                onResetPage();
              }}
              className="text-xs"
            >
              {t('table.clearFilter')}
            </DropdownMenuItem>
          </>
        )}
      </StandardTableDropdownMenuContent>
    </DropdownMenu>
  );
};

const StandardTableToolbarButton = ({
  label,
  iconClass,
  icon,
  onClick,
  disabled = false,
  active = false,
  pressed,
  buttonRef,
  tooltipDisabled = false,
  text,
}: {
  label: string;
  iconClass?: string;
  icon?: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  pressed?: boolean;
  buttonRef?: Ref<HTMLButtonElement>;
  tooltipDisabled?: boolean;
  text?: string;
}) => (
  <Tooltip disabled={tooltipDisabled}>
    <TooltipTrigger asChild>
      <span className="inline-flex">
        <Button
          type="button"
          ref={buttonRef}
          aria-label={label}
          aria-pressed={pressed}
          variant={active || pressed ? 'secondary' : 'outline'}
          size="sm"
          className={`${TABLE_CONTROL_BUTTON_CLASSNAME} aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary`}
          onClick={(e) => {
            e.stopPropagation();
            onClick();
          }}
          disabled={disabled}
        >
          {icon ?? <i className={`fa-solid ${iconClass} text-xs`} aria-hidden="true"></i>}
          {text && <span>{text}</span>}
        </Button>
      </span>
    </TooltipTrigger>
    <StandardTableTooltipContent side="bottom">{label}</StandardTableTooltipContent>
  </Tooltip>
);

const slugify = (s: string) => s.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();

const getStorageKey = (t: string, suffix: StorageSuffix) => `praetor_table_${suffix}_${t}`;

// Client-local view ordering for server-backed mode. The server has no `sort_order`
// column (v1), so the user's preferred ordering is persisted per `viewKey` on this device.
const getViewOrderStorageKey = (viewKey: string) => `praetor_table_vieworder_${viewKey}`;

// Schema version stamped onto the server `config` payload. Mirrors the backend's
// table-config validator so a future migration can detect and upgrade old payloads.
const SERVER_VIEW_SCHEMA_VERSION = 2;

// Per-view server metadata kept alongside the `CustomView[]` list so the shared
// apply/dirty helpers stay untouched (they only read the `CustomView` fields) while
// the submenu can still gate UI by ownership/permission.
type ServerViewMeta = { access: SavedViewAccess; ownerId: string; ownerName: string };

// `config` maps 1:1 onto `CustomView` minus id/name. Map the server DTO into the
// in-memory `CustomView` shape the apply/dirty logic already understands, reusing the
// same lenient parsers as the localStorage path so junk in `jsonb` can't crash a render.
const serverViewToCustomView = (dto: SavedViewDto): CustomView => {
  const config = dto.config ?? {};
  const hiddenColIds = Array.isArray(config.hiddenColIds)
    ? (config.hiddenColIds.filter((id) => typeof id === 'string') as string[])
    : [];
  return {
    id: dto.id,
    name: dto.name,
    hiddenColIds,
    columnOrder: parseColumnOrder(config.columnOrder),
    sortState: parseSortState(config.sortState),
    filterState: parseFilterState(config.filterState),
  };
};

// Build the opaque `config` payload persisted to the server from a `CustomView`.
const customViewToConfig = (view: {
  hiddenColIds: string[];
  columnOrder: string[];
  sortState: SortState;
  filterState: FilterState;
}): Record<string, unknown> => ({
  schemaVersion: SERVER_VIEW_SCHEMA_VERSION,
  hiddenColIds: view.hiddenColIds,
  columnOrder: view.columnOrder,
  sortState: view.sortState,
  filterState: view.filterState,
});

const readViewOrder = (viewKey: string): string[] => {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(getViewOrderStorageKey(viewKey)) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
};

const writeViewOrder = (viewKey: string, order: string[]) => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(getViewOrderStorageKey(viewKey), JSON.stringify(order));
  } catch {}
};

// Apply the device-local ordering to a freshly fetched list: known ids keep their
// saved order, anything new (or shared after the order was saved) is appended.
const applyViewOrder = (views: CustomView[], order: string[]): CustomView[] => {
  if (order.length === 0) return views;
  const orderIndex = new Map(order.map((id, idx) => [id, idx]));
  return views.toSorted((a, b) => {
    const ai = orderIndex.get(a.id);
    const bi = orderIndex.get(b.id);
    if (ai == null && bi == null) return 0;
    if (ai == null) return 1;
    if (bi == null) return -1;
    return ai - bi;
  });
};

const sanitizeColumnWidths = (
  value: unknown,
  validIds?: ReadonlySet<string>,
): Record<string, number> => {
  if (typeof value !== 'object' || value === null) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      ([id, width]) =>
        (!validIds || validIds.has(id)) && typeof width === 'number' && Number.isFinite(width),
    ),
  );
};

const FONT_SIZES = ['xs', 'sm', 'base'] as const;
type FontSize = (typeof FONT_SIZES)[number];
const FONT_SIZE_CLASSES: Record<FontSize, string> = {
  xs: 'text-xs',
  sm: 'text-sm',
  base: 'text-base',
};
const DEFAULT_FONT_SIZE: FontSize = 'sm';
const FONT_SIZE_STORAGE_KEY = 'praetor_table_fontsize';
const FONT_SIZE_CHANGE_EVENT = 'praetor:table-font-size-change';

const isFontSize = (value: unknown): value is FontSize =>
  typeof value === 'string' && (FONT_SIZES as readonly string[]).includes(value);

const VIEW_ERROR_DURATION_MS = 3000;
const COPIED_FEEDBACK_DURATION_MS = 1500;
const DEFAULT_COL_WIDTH = 150;
const DEFAULT_MIN_COL_WIDTH = 56;
const HEADER_TEXT_CHAR_WIDTH = 7;
const HEADER_CELL_HORIZONTAL_PADDING = 24;
const HEADER_RESIZE_GUTTER_WIDTH = 0;
const HEADER_SORT_BUTTON_HORIZONTAL_PADDING = 16;
const HEADER_SORT_ICON_WIDTH = 12;
const HEADER_SORT_ICON_GAP = 4;
const HEADER_FILTER_BUTTON_WIDTH = 24;
const HEADER_CONTENT_GAP = 4;
const ACTION_COLUMN_WIDTH = 64;
const STICKY_ACTION_COLUMN_SEPARATOR_CLASS = 'shadow-[-1px_0_0_0_var(--border)]';
const ROW_VALUE_CELL_HOVER_CLASS =
  'hover:bg-transparent [&:has(.standard-table-value-cell:hover)_.standard-table-value-cell]:bg-muted/50';
const ACTION_MENU_CONTENT_CLASSNAME = 'w-max min-w-[9rem] max-w-[calc(100vw-2rem)] p-1';
const ACTION_MENU_ITEMS_CLASSNAME = 'flex flex-col gap-0.5';
const ACTION_MENU_BUTTON_CLASSNAME =
  'flex h-7 w-full items-center justify-start gap-2 rounded-sm px-2 text-xs font-medium whitespace-nowrap text-popover-foreground outline-hidden transition-colors hover:bg-accent hover:text-accent-foreground disabled:pointer-events-none disabled:opacity-50';

type ActionMenuItem = typeof DropdownMenuItem | typeof ContextMenuItem;

const StandardTablePopupZIndexContext = createContext<number | undefined>(undefined);

const useStandardTablePopupStyle = (style: CSSProperties | undefined) => {
  const popupZIndex = useContext(StandardTablePopupZIndexContext);
  return popupZIndex === undefined ? style : { ...style, zIndex: popupZIndex };
};

const StandardTableDropdownMenuContent = ({
  style,
  ...props
}: ComponentProps<typeof DropdownMenuContent>) => (
  <DropdownMenuContent {...props} style={useStandardTablePopupStyle(style)} />
);

const StandardTableDropdownMenuSubContent = ({
  style,
  ...props
}: ComponentProps<typeof DropdownMenuSubContent>) => (
  <DropdownMenuSubContent {...props} style={useStandardTablePopupStyle(style)} />
);

const StandardTableContextMenuContent = ({
  style,
  ...props
}: ComponentProps<typeof ContextMenuContent>) => (
  <ContextMenuContent {...props} style={useStandardTablePopupStyle(style)} />
);

const StandardTableSelectContent = ({ style, ...props }: ComponentProps<typeof SelectContent>) => (
  <SelectContent {...props} style={useStandardTablePopupStyle(style)} />
);

const StandardTableTooltipContent = ({
  style,
  ...props
}: ComponentProps<typeof TooltipContent>) => (
  <TooltipContent {...props} style={useStandardTablePopupStyle(style)} />
);

const getNestedTableModalZIndex = (popupZIndex: number | undefined) =>
  popupZIndex === undefined ? undefined : popupZIndex - 10;

type ViewModalState = { kind: 'create' } | { kind: 'edit'; view: CustomView } | null;
type StateUpdate<T> = T | ((prev: T) => T);
type TableViewApplication = ReturnType<typeof computeViewApplication>;
const columnOrdersEqual = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && left.every((id, index) => id === right[index]);
const setMembershipEqual = (
  left: ReadonlySet<string>,
  right: ReadonlySet<string>,
  relevantIds: ReadonlySet<string>,
) => {
  for (const id of relevantIds) {
    if (left.has(id) !== right.has(id)) return false;
  }
  return true;
};
type TableViewState = {
  sortState: SortState;
  filterState: FilterState;
  hiddenColIds: Set<string>;
  columnOrder: ColumnOrderState;
  activeViewId: string | null;
};
type TableViewAction =
  | { type: 'set-active-view'; activeViewId: string | null }
  | { type: 'set-filter-state'; filterState: FilterState; activeViewId?: string | null }
  | { type: 'set-hidden-columns'; hiddenColIds: Set<string> }
  | { type: 'set-column-order'; columnOrder: ColumnOrderState }
  | { type: 'set-sort-state'; sortState: SortState }
  | {
      type: 'apply-view';
      application: TableViewApplication;
      activeViewId?: string | null;
    }
  | { type: 'apply-column-visibility'; hiddenColIds: Set<string> };

const tableViewReducer = (state: TableViewState, action: TableViewAction): TableViewState => {
  switch (action.type) {
    case 'set-active-view':
      return { ...state, activeViewId: action.activeViewId };
    case 'set-filter-state':
      return {
        ...state,
        filterState: action.filterState,
        activeViewId: action.activeViewId === undefined ? state.activeViewId : action.activeViewId,
      };
    case 'set-hidden-columns':
      return { ...state, hiddenColIds: action.hiddenColIds };
    case 'set-column-order':
      return { ...state, columnOrder: action.columnOrder };
    case 'set-sort-state':
      return { ...state, sortState: action.sortState };
    case 'apply-view':
      return {
        ...state,
        hiddenColIds: action.application.hiddenColIds,
        columnOrder: action.application.columnOrder,
        sortState: action.application.sortState,
        filterState: action.application.filterState,
        activeViewId: action.activeViewId === undefined ? state.activeViewId : action.activeViewId,
      };
    case 'apply-column-visibility': {
      const filterState = { ...state.filterState };
      let filtersChanged = false;
      for (const colId of action.hiddenColIds) {
        if (filterState[colId]) {
          delete filterState[colId];
          filtersChanged = true;
        }
      }
      return {
        ...state,
        hiddenColIds: action.hiddenColIds,
        sortState:
          state.sortState && action.hiddenColIds.has(state.sortState.colId)
            ? null
            : state.sortState,
        filterState: filtersChanged ? filterState : state.filterState,
        activeViewId: null,
      };
    }
  }
};

type ColumnValue<T> = T[keyof T] | string | number | boolean | null | undefined;

export type Column<T> = {
  header: string;
  /** Minimum rendered column width, including the table cell's horizontal padding. */
  minWidth?: number;
  /** Optional narrower floor when intrinsic content determines the column width. */
  autoFitMinWidth?: number;
  accessorKey?: keyof T;
  accessorFn?: (row: T) => string | number | boolean | null | undefined;
  cell?: (info: {
    getValue: () => ColumnValue<T>;
    row: T;
    value: ColumnValue<T>;
    sort?: SortingState[number];
  }) => ReactNode;
  id?: string; // Unique ID for the column, required if accessorKey is missing
  className?: string;
  headerClassName?: string;
  disableSorting?: boolean;
  disableFiltering?: boolean;
  /** Column IDs for all data parents, listed from the root to the nearest parent. */
  filterParents?: readonly string[];
  /** Persist stable keys when filter labels can be renamed. CSV uses the label. */
  filterKeys?: ReadonlyMap<string, string>;
  /** Convert labels from older saved views to stable filter keys on read. */
  restoreFilterValue?: (value: string) => string;
  filterFormat?: (value: ColumnValue<T>) => string;
  align?: 'left' | 'center' | 'right';
  hidden?: boolean;
  /** Starts hidden in the default layout and can be shown from the column menu. */
  defaultHidden?: boolean;
  legacyHiddenColumnIds?: string[];
  legacySortColumnIds?: string[];
  legacyFilterColumnIds?: string[];
  mapLegacyFilterValue?: (value: string, legacyColumnId: string) => string | null | undefined;
  legacySortAccessorFn?: (
    row: T,
    legacyColumnId: string,
  ) => string | number | boolean | null | undefined;
  legacyFilterAccessorFn?: (
    row: T,
    legacyColumnId: string,
  ) => string | number | boolean | null | undefined;
  sticky?: 'right';
  /** Render action buttons directly while keeping the column outside layout preferences. */
  inlineActions?: boolean;
  onCellDoubleClick?: (row: T) => void; // Cell-level double click handler
};

const renderColumnValue = <T,>(
  col: Column<T>,
  row: T,
  value: ColumnValue<T>,
  sort?: SortingState[number],
) => (col.cell ? col.cell({ getValue: () => value, row, value, sort }) : (value as ReactNode));

const getColumnId = <T,>(col: Column<T>) =>
  col.id || (col.accessorKey ? String(col.accessorKey) : undefined) || col.header;

const getDefaultHiddenColumnIds = <T,>(columns: Column<T>[] | undefined) =>
  (columns ?? []).filter((column) => column.defaultHidden).map(getColumnId);

const isTableActionColumn = <T,>(col: Column<T>) =>
  getColumnId(col) === 'actions' ||
  (col.sticky === 'right' && col.accessorKey == null && col.accessorFn == null);

const isTableReorderableColumn = <T,>(col: Column<T>) =>
  !col.hidden && col.sticky !== 'right' && !isTableActionColumn(col);

const getReorderableColumnIds = <T,>(columns: Column<T>[] | undefined) => {
  const ids: string[] = [];
  for (const column of columns ?? []) {
    if (isTableReorderableColumn(column)) ids.push(getColumnId(column));
  }
  return ids;
};

const getViewApplicationForColumns = <T,>(view: CustomView, columns: Column<T>[] | undefined) => {
  const gearIds = new Set<string>();
  const reorderableIds = new Set<string>();
  const allIds = new Set<string>();
  const hiddenColumnAliases = new Map<string, string[]>();
  const sortColumnAliases = new Map<string, string>();
  const filterColumnAliases = new Map<string, LegacyFilterColumnAlias[]>();
  for (const column of columns ?? []) {
    const columnId = getColumnId(column);
    allIds.add(columnId);
    if (!column.hidden && !isTableActionColumn(column)) {
      gearIds.add(columnId);
      if (column.sticky !== 'right') reorderableIds.add(columnId);
      for (const legacyId of column.legacyHiddenColumnIds ?? []) {
        const mappedIds = hiddenColumnAliases.get(legacyId);
        if (mappedIds) mappedIds.push(columnId);
        else hiddenColumnAliases.set(legacyId, [columnId]);
      }
      for (const legacyId of column.legacySortColumnIds ?? []) {
        if (!sortColumnAliases.has(legacyId)) sortColumnAliases.set(legacyId, columnId);
      }
      for (const legacyId of column.legacyFilterColumnIds ?? []) {
        const mappedFilters = filterColumnAliases.get(legacyId);
        const alias = { columnId, mapValue: column.mapLegacyFilterValue };
        if (mappedFilters) mappedFilters.push(alias);
        else filterColumnAliases.set(legacyId, [alias]);
      }
    }
  }
  const application = computeViewApplication(
    view,
    gearIds,
    allIds,
    {
      hiddenColumnAliases,
      sortColumnAliases,
      filterColumnAliases,
    },
    reorderableIds,
  );
  for (const column of columns ?? []) {
    if (!column.restoreFilterValue) continue;
    const id = getColumnId(column);
    const values = application.filterState[id];
    if (values) application.filterState[id] = [...new Set(values.map(column.restoreFilterValue))];
  }
  // Saved layouts include every known reorderable column, including hidden ones.
  // New optional columns should start hidden in layouts saved before they existed.
  const savedColumnIds = new Set(view.columnOrder);
  for (const id of getDefaultHiddenColumnIds(columns)) {
    if (gearIds.has(id) && !savedColumnIds.has(id)) application.hiddenColIds.add(id);
  }
  return application;
};

const normalizeViewForColumns = <T,>(
  view: CustomView,
  columns: Column<T>[] | undefined,
): CustomView => {
  const application = getViewApplicationForColumns(view, columns);
  return {
    ...view,
    hiddenColIds: Array.from(application.hiddenColIds),
    columnOrder: application.columnOrder,
    sortState: application.sortState,
    filterState: application.filterState,
  };
};

const readRawPersistedFilterState = (title: string): FilterState | null => {
  if (typeof window === 'undefined') return null;
  try {
    const stored = localStorage.getItem(getStorageKey(title, STORAGE_SUFFIX.filters));
    return stored ? parseFilterState(JSON.parse(stored)) : null;
  } catch {
    return null;
  }
};

const normalizeFilterStateForColumns = <T,>(
  filterState: FilterState,
  columns: Column<T>[] | undefined,
): FilterState =>
  normalizeViewForColumns(
    {
      id: '',
      name: '',
      hiddenColIds: [],
      columnOrder: [],
      sortState: null,
      filterState,
    },
    columns,
  ).filterState;

const readPersistedFilterState = <T,>(
  title: string,
  columns: Column<T>[] | undefined,
): FilterState => {
  if (columns === undefined) return {};
  const persisted = readRawPersistedFilterState(title);
  return persisted ? normalizeFilterStateForColumns(persisted, columns) : {};
};

const persistFilterState = (title: string, filterState: FilterState) => {
  if (typeof window === 'undefined') return;
  const key = getStorageKey(title, STORAGE_SUFFIX.filters);
  try {
    if (Object.keys(filterState).length > 0) {
      localStorage.setItem(key, JSON.stringify(filterState));
    } else {
      localStorage.removeItem(key);
    }
  } catch {}
};

const readStoredActiveViewId = (title: string) => {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(getStorageKey(title, STORAGE_SUFFIX.activeView));
};

const readInitialCustomViews = (title: string, isServerBacked: boolean) => {
  if (typeof window === 'undefined' || isServerBacked) return [];
  return parseStoredViews(localStorage.getItem(getStorageKey(title, STORAGE_SUFFIX.customViews)));
};

const readRowsPerPageOverride = (key: string) => {
  if (typeof window === 'undefined') return null;
  try {
    const value = Number(localStorage.getItem(key));
    return isTablePageSize(value) ? value : null;
  } catch {
    return null;
  }
};

const readLegacyFontSize = (title: string): FontSize | null => {
  const saved = localStorage.getItem(getStorageKey(title, STORAGE_SUFFIX.fontSize));
  return isFontSize(saved) ? saved : null;
};

const readInitialFontSize = (title: string, fontKey: string): FontSize => {
  if (typeof window === 'undefined') return DEFAULT_FONT_SIZE;

  const saved = localStorage.getItem(fontKey);
  if (isFontSize(saved)) return saved;
  if (saved !== null) return DEFAULT_FONT_SIZE;

  return readLegacyFontSize(title) ?? DEFAULT_FONT_SIZE;
};

const persistFontSize = (fontSize: FontSize, fontKey: string) => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(fontKey, fontSize);
  } catch {}
  window.dispatchEvent(
    new CustomEvent<FontSize>(FONT_SIZE_CHANGE_EVENT + fontKey, { detail: fontSize }),
  );
};

const readInitialColumnSizing = (title: string): ColumnSizingState => {
  if (typeof window === 'undefined') return {};
  const saved = localStorage.getItem(getStorageKey(title, STORAGE_SUFFIX.colWidths));
  if (saved) {
    try {
      return sanitizeColumnWidths(JSON.parse(saved));
    } catch {}
  }
  return {};
};

type StandardTableUiState = {
  currentPage: number;
  gearOpen: boolean;
  openActionMenuRowId: string | null;
  openContextMenuRowId: string | null;
  rowsPerPageOverride: { key: string; value: TablePageSize } | null;
  fontSize: FontSize;
  autoFit: boolean;
  columnSizing: ColumnSizingState;
  customViews: CustomView[];
  serverViewMeta: Map<string, ServerViewMeta>;
  viewsLoading: boolean;
  viewsLoadFailed: boolean;
  viewBusy: boolean;
  shareModalView: CustomView | null;
  viewsSubmenuOpen: boolean;
  modalState: ViewModalState;
  draggingViewId: string | null;
  dragOverViewId: string | null;
  copiedViewId: string | null;
  viewError: string | null;
  pasteModalOpen: boolean;
  pasteText: string;
  pasteError: string | null;
  filterSearchByColumnId: Record<string, string>;
};

type StandardTableUiValue = StandardTableUiState[keyof StandardTableUiState];
type StandardTableUiUpdate = StateUpdate<StandardTableUiValue>;

type StandardTableUiAction =
  | { type: 'setField'; field: keyof StandardTableUiState; update: StandardTableUiUpdate }
  | { type: 'patch'; values: Partial<StandardTableUiState> };

const resolveStateUpdate = <T,>(current: T, update: StateUpdate<T>): T =>
  typeof update === 'function' ? (update as (prev: T) => T)(current) : update;

const createInitialStandardTableUiState = ({
  title,
  isServerBacked,
  viewKey,
  fontKey,
}: {
  fontKey: string;
  title: string;
  isServerBacked: boolean;
  viewKey: string | undefined;
}): StandardTableUiState => ({
  currentPage: 1,
  gearOpen: false,
  openActionMenuRowId: null,
  openContextMenuRowId: null,
  rowsPerPageOverride: null,
  fontSize: readInitialFontSize(title, fontKey),
  autoFit: true,
  columnSizing: readInitialColumnSizing(title),
  customViews: readInitialCustomViews(title, isServerBacked),
  serverViewMeta: new Map(),
  viewsLoading: Boolean(isServerBacked && viewKey),
  viewsLoadFailed: false,
  viewBusy: false,
  shareModalView: null,
  viewsSubmenuOpen: false,
  modalState: null,
  draggingViewId: null,
  dragOverViewId: null,
  copiedViewId: null,
  viewError: null,
  pasteModalOpen: false,
  pasteText: '',
  pasteError: null,
  filterSearchByColumnId: {},
});

const standardTableUiReducer = (
  state: StandardTableUiState,
  action: StandardTableUiAction,
): StandardTableUiState => {
  switch (action.type) {
    case 'setField':
      return {
        ...state,
        [action.field]: resolveStateUpdate(
          state[action.field],
          action.update as StateUpdate<(typeof state)[typeof action.field]>,
        ),
      };
    case 'patch':
      return { ...state, ...action.values };
  }
};

const createInitialTableViewState = <T,>({
  title,
  columns,
  initialFilterState,
  suppressSavedView,
  skipSavedView,
  defaultViewId,
  isServerBacked,
}: {
  title: string;
  columns: Column<T>[] | undefined;
  initialFilterState: Record<string, string[]> | undefined;
  suppressSavedView: boolean;
  skipSavedView: boolean;
  defaultViewId: string | null;
  isServerBacked: boolean;
}): TableViewState => {
  const activeViewId = skipSavedView ? null : (defaultViewId ?? readStoredActiveViewId(title));
  const baseState: TableViewState = {
    sortState: null,
    filterState:
      initialFilterState ?? (suppressSavedView ? {} : readPersistedFilterState(title, columns)),
    hiddenColIds: new Set(getDefaultHiddenColumnIds(columns)),
    columnOrder: getReorderableColumnIds(columns),
    activeViewId,
  };
  if (!activeViewId || isServerBacked) return baseState;

  const view = readInitialCustomViews(title, false).find(
    (candidate) => candidate.id === activeViewId,
  );
  if (!view) {
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(getStorageKey(title, STORAGE_SUFFIX.activeView));
      } catch {}
    }
    return { ...baseState, activeViewId: null };
  }

  const application = getViewApplicationForColumns(view, columns);
  return {
    ...baseState,
    hiddenColIds: application.hiddenColIds,
    columnOrder: application.columnOrder,
    sortState: application.sortState,
    filterState: application.filterState,
  };
};

export type StandardTableProps<T extends object = object> = {
  title: string;
  /**
   * Stable identity used for local table preferences and saved views. Defaults to `title` for
   * backward compatibility. Use this when multiple tables share the same translated title.
   */
  persistenceKey?: string;
  /** Separate defaults where legacy tables share a translated title and local view list. */
  localDefaultScope?: string;
  /** Override the header count, including when client-side data is supplied. */
  totalCount?: number;
  totalLabel?: string;
  headerExtras?: ReactNode;
  headerAction?: ReactNode;
  /** Whether users and saved views may hide columns. Defaults to true. */
  allowColumnHiding?: boolean;
  /** Hide the internal export when the parent provides a customer-safe export. */
  showExport?: boolean;
  /** Override the built-in visible-row CSV export (for server-generated reports). */
  onExportCsv?: () => void | Promise<void>;
  /** Disables the export action while a custom export is in progress. */
  isExporting?: boolean;
  /**
   * Hide saved-view and column configuration controls. Defaults to true.
   * Font-size and CSV controls remain available.
   */
  showConfigurationControls?: boolean;
  containerClassName?: string;
  tableContainerClassName?: string;
  /** Stacking level for all portaled table menus, selects, tooltips, and nested view dialogs. */
  popupZIndex?: number;
  footer?: ReactNode;
  footerClassName?: string;
  children?: ReactNode;
  emptyState?: ReactNode;
  isLoading?: boolean;
  loadingState?: ReactNode;
  data?: T[];
  columns?: Column<T>[];
  defaultRowsPerPage?: number;
  /** Move to the page containing a row appended after mount. Defaults to false. */
  autoRevealNewRows?: boolean;
  /** Temporarily ignore column filters without discarding the user’s selections. */
  suspendColumnFilters?: boolean;
  /** Keep matching rows visible regardless of active column filters. */
  shouldBypassFilters?: (row: T) => boolean;
  /**
   * Minimum visible body rows. When the current page has fewer rows than this,
   * the body is padded with inert placeholder rows so the table footprint stays
   * stable across empty / sparse / full states. Defaults to 4.
   */
  minBodyRows?: number;
  getRowId?: (row: T) => string;
  getRowProps?: (row: T) => React.ComponentProps<typeof TableRow>;
  rowClassName?: (row: T) => string;
  disabledRow?: (row: T) => boolean;
  onRowClick?: (row: T) => void;
  initialFilterState?: Record<string, string[]>;
  /** Built-in filter for a local table without a personal default. Direct links always win. */
  localFallbackFilterState?: Record<string, string[]>;
  /**
   * Force programmatic/deep-link mode: skip hydrating the persisted saved view on
   * mount even when `initialFilterState` is still empty. Use when the filter value
   * is resolved asynchronously (e.g. a quick-view product id that needs the loaded
   * product list to map to a column), so a saved view that hides the filter column
   * can't slip in before the filter materializes.
   */
  suppressSavedView?: boolean;
  /**
   * Stable scope key (e.g. `projects.directory`). When set, the table switches to
   * SERVER-BACKED mode: custom views are loaded from / persisted to the shared
   * `viewsApi` store (own + shared, owner/read/write gating) instead of localStorage.
   * When absent, the table keeps its legacy per-device localStorage view behavior.
   */
  viewKey?: string;
};

const useStandardTableController = <T extends object>({
  title,
  persistenceKey,
  localDefaultScope,
  totalCount: externalTotalCount,
  totalLabel,
  headerExtras,
  headerAction,
  allowColumnHiding = true,
  onExportCsv,
  showExport = true,
  isExporting = false,
  showConfigurationControls = true,
  containerClassName,
  tableContainerClassName,
  popupZIndex,
  footer: externalFooter,
  footerClassName,
  children,
  emptyState,
  isLoading = false,
  loadingState,
  data,
  columns,
  defaultRowsPerPage = 10,
  autoRevealNewRows = false,
  suspendColumnFilters = false,
  shouldBypassFilters,
  minBodyRows = 4,
  getRowId,
  getRowProps,
  rowClassName,
  disabledRow,
  onRowClick,
  initialFilterState: linkedFilterState,
  localFallbackFilterState,
  suppressSavedView = false,
  viewKey,
}: StandardTableProps<T>) => {
  const { t } = useTranslation('common');
  const userId = useContext(CurrentUserIdContext);
  const createView = useMemo(() => viewCreation(userId, viewsApi.create), [userId]);
  const copyView = useMemo(() => viewCreation(userId, viewsApi.create), [userId]);
  const scope = viewStorageScope(userId, useContext(ViewRoleContext));
  const tableId = persistenceKey ?? title;
  const storageIdentity = scope ? encodeURIComponent(tableId) + scope : slugify(tableId);
  const orderKey = viewKey && (scope ? encodeURIComponent(viewKey) + scope : slugify(viewKey));
  const fontKey = FONT_SIZE_STORAGE_KEY + scope;
  useEffect(() => {
    if (!scope) return;
    try {
      localStorage.removeItem(getStorageKey(slugify(tableId), STORAGE_SUFFIX.filters));
    } catch {}
  }, [scope, tableId]);
  const preferredRowsPerPage = useContext(TablePageSizeContext);
  const baseRowsKey = getStorageKey(slugify(tableId), STORAGE_SUFFIX.rows);
  // An old browser-wide value has no owner, so signed-in users only read their own key.
  const rowsKey = userId ? `${baseRowsKey}:${encodeURIComponent(userId)}` : baseRowsKey;
  const savedRowsPerPage = useMemo(() => readRowsPerPageOverride(rowsKey), [rowsKey]);
  const isServerBacked = viewKey != null;
  const hasResolvedColumns = columns !== undefined;
  const tableContainerRef = useRef<HTMLDivElement | null>(null);
  const previousDataRef = useRef(data);
  const manualColumnOrderBaselineRef = useRef<ColumnOrderState | null>(null);
  const manualHiddenColIdsBaselineRef = useRef<Set<string> | null>(null);

  const localDefaultKey =
    !isServerBacked && userId
      ? `${getStorageKey(encodeURIComponent(localDefaultScope ?? tableId), STORAGE_SUFFIX.defaultView)}${scope}`
      : null;
  const [localDefaultAtEntry] = useState(() => {
    if (!localDefaultKey || typeof window === 'undefined') return null;
    const id = localStorage.getItem(localDefaultKey);
    return id && readInitialCustomViews(storageIdentity, false).some((view) => view.id === id)
      ? id
      : null;
  });

  const [defaultViewId, setDefaultViewId] = useState(localDefaultAtEntry);
  const initialFilterState =
    linkedFilterState ?? (localDefaultAtEntry ? undefined : localFallbackFilterState);
  // Deep links take precedence over both the default and the last active view,
  // including when the caller resolves a programmatic filter asynchronously.
  const skipSavedView =
    suppressSavedView ||
    !showConfigurationControls ||
    (initialFilterState != null && Object.keys(initialFilterState).length > 0);
  const skipSavedViewRef = useLatestRef(skipSavedView);
  const [tableViewState, dispatchTableView] = useReducer(tableViewReducer, null, () =>
    createInitialTableViewState({
      title: storageIdentity,
      columns,
      initialFilterState,
      suppressSavedView,
      skipSavedView,
      defaultViewId,
      isServerBacked,
    }),
  );
  const { sortState, filterState, hiddenColIds, columnOrder, activeViewId } = tableViewState;
  const filterStateRef = useLatestRef(filterState);

  const [tableUiState, dispatchTableUi] = useReducer(
    standardTableUiReducer,
    { title: storageIdentity, isServerBacked, viewKey, fontKey },
    createInitialStandardTableUiState,
  );
  const setTableUiField = useCallback(
    <K extends keyof StandardTableUiState>(
      field: K,
      update: StateUpdate<StandardTableUiState[K]>,
    ) => {
      dispatchTableUi({ type: 'setField', field, update: update as StandardTableUiUpdate });
    },
    [],
  );
  const {
    currentPage,
    gearOpen,
    openActionMenuRowId,
    openContextMenuRowId,
    rowsPerPageOverride,
    fontSize,
    autoFit,
    columnSizing,
    customViews,
    serverViewMeta,
    viewsLoading,
    viewsLoadFailed,
    viewBusy,
    shareModalView,
    viewsSubmenuOpen,
    modalState,
    draggingViewId,
    dragOverViewId,
    copiedViewId,
    viewError,
    pasteModalOpen,
    pasteText,
    pasteError,
    filterSearchByColumnId,
  } = tableUiState;
  const rowsPerPage = resolveRowsPerPage({
    rowsPerPageOverride,
    rowsKey,
    savedRowsPerPage,
    preferredRowsPerPage,
    defaultRowsPerPage,
  });
  const setCurrentPage = useCallback(
    (update: StateUpdate<number>) => setTableUiField('currentPage', update),
    [setTableUiField],
  );
  const setGearOpen = useCallback(
    (update: StateUpdate<boolean>) => setTableUiField('gearOpen', update),
    [setTableUiField],
  );
  const setOpenActionMenuRowId = useCallback(
    (update: StateUpdate<string | null>) => setTableUiField('openActionMenuRowId', update),
    [setTableUiField],
  );
  const setOpenContextMenuRowId = useCallback(
    (update: StateUpdate<string | null>) => setTableUiField('openContextMenuRowId', update),
    [setTableUiField],
  );
  const setFontSize = useCallback(
    (update: StateUpdate<FontSize>) => setTableUiField('fontSize', update),
    [setTableUiField],
  );
  const fontSizeRef = useLatestRef(fontSize);
  const setColumnSizing = useCallback(
    (update: StateUpdate<ColumnSizingState>) => setTableUiField('columnSizing', update),
    [setTableUiField],
  );
  const setCustomViews = useCallback(
    (update: StateUpdate<CustomView[]>) => setTableUiField('customViews', update),
    [setTableUiField],
  );
  const setServerViewMeta = useCallback(
    (update: StateUpdate<Map<string, ServerViewMeta>>) => setTableUiField('serverViewMeta', update),
    [setTableUiField],
  );
  const setViewsLoading = useCallback(
    (update: StateUpdate<boolean>) => setTableUiField('viewsLoading', update),
    [setTableUiField],
  );
  const setViewsLoadFailed = useCallback(
    (update: StateUpdate<boolean>) => setTableUiField('viewsLoadFailed', update),
    [setTableUiField],
  );
  const setViewBusy = useCallback(
    (update: StateUpdate<boolean>) => setTableUiField('viewBusy', update),
    [setTableUiField],
  );
  const setShareModalView = useCallback(
    (update: StateUpdate<CustomView | null>) => setTableUiField('shareModalView', update),
    [setTableUiField],
  );
  const setViewsSubmenuOpen = useCallback(
    (update: StateUpdate<boolean>) => setTableUiField('viewsSubmenuOpen', update),
    [setTableUiField],
  );
  const setModalState = useCallback(
    (update: StateUpdate<ViewModalState>) => setTableUiField('modalState', update),
    [setTableUiField],
  );
  const clearSaveColumnLayoutTip = useCallback(() => {
    manualColumnOrderBaselineRef.current = null;
    manualHiddenColIdsBaselineRef.current = null;
  }, []);
  const setDraggingViewId = useCallback(
    (update: StateUpdate<string | null>) => setTableUiField('draggingViewId', update),
    [setTableUiField],
  );
  const setDragOverViewId = useCallback(
    (update: StateUpdate<string | null>) => setTableUiField('dragOverViewId', update),
    [setTableUiField],
  );
  const setCopiedViewId = useCallback(
    (update: StateUpdate<string | null>) => setTableUiField('copiedViewId', update),
    [setTableUiField],
  );
  const setViewError = useCallback(
    (update: StateUpdate<string | null>) => setTableUiField('viewError', update),
    [setTableUiField],
  );
  const setPasteModalOpen = useCallback(
    (update: StateUpdate<boolean>) => setTableUiField('pasteModalOpen', update),
    [setTableUiField],
  );
  const setPasteText = useCallback(
    (update: StateUpdate<string>) => setTableUiField('pasteText', update),
    [setTableUiField],
  );
  const setPasteError = useCallback(
    (update: StateUpdate<string | null>) => setTableUiField('pasteError', update),
    [setTableUiField],
  );
  const setFilterSearchByColumnId = useCallback(
    (update: StateUpdate<Record<string, string>>) =>
      setTableUiField('filterSearchByColumnId', update),
    [setTableUiField],
  );

  useEffect(() => {
    const applyFontSize = (next: FontSize) => {
      if (fontSizeRef.current === next) return;
      fontSizeRef.current = next;
      setFontSize(next);
    };
    const handleFontSizeChange = (event: Event) => {
      const next = (event as CustomEvent<unknown>).detail;
      if (isFontSize(next)) applyFontSize(next);
    };
    const handleFontSizeStorageChange = (event: StorageEvent) => {
      if (
        event.key !== fontKey ||
        (event.storageArea !== null && event.storageArea !== localStorage)
      ) {
        return;
      }
      applyFontSize(isFontSize(event.newValue) ? event.newValue : DEFAULT_FONT_SIZE);
    };

    window.addEventListener(FONT_SIZE_CHANGE_EVENT + fontKey, handleFontSizeChange);
    window.addEventListener('storage', handleFontSizeStorageChange);

    const saved = localStorage.getItem(fontKey);
    if (isFontSize(saved)) {
      applyFontSize(saved);
    } else if (saved === null) {
      const legacyValue = readLegacyFontSize(storageIdentity);
      if (legacyValue) persistFontSize(legacyValue, fontKey);
    }

    return () => {
      window.removeEventListener(FONT_SIZE_CHANGE_EVENT + fontKey, handleFontSizeChange);
      window.removeEventListener('storage', handleFontSizeStorageChange);
    };
  }, [fontSizeRef, setFontSize, storageIdentity, fontKey]);

  // Upsert a view's ownership/permission metadata from a server response (server-backed only).
  const rememberServerViewMeta = useCallback(
    (dto: SavedViewDto) => {
      setServerViewMeta((prev) => {
        const next = new Map(prev);
        next.set(dto.id, { access: dto.access, ownerId: dto.ownerId, ownerName: dto.ownerName });
        return next;
      });
    },
    [setServerViewMeta],
  );
  // Read by the legacy-view migration so it can re-point a persisted active-view id (an old local
  // UUID) at the new server id after upload, without becoming a load-effect dependency.
  const activeViewIdRef = useLatestRef(activeViewId);
  const columnsRef = useLatestRef(columns);
  const filterPersistenceContextRef = useRef({
    storageIdentity,
    hasResolvedColumns,
    hasTransientFilters: initialFilterState !== undefined || suppressSavedView,
  });
  // Defaults and shared views must not copy their filters into the
  // browser fallback that survives revocation or a change of account.
  const skipNextFilterPersistenceRef = useRef(Boolean(defaultViewId && !skipSavedView));
  const copiedTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viewErrorTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viewsAppliedOnceRef = useRef(!isServerBacked);
  const hasSeenInitialFilterStateRef = useRef(initialFilterState !== undefined);

  const handleGearOpenChange = useCallback(
    (open: boolean) => {
      if (!open) setViewsSubmenuOpen(false);
      setGearOpen(open);
    },
    [setGearOpen, setViewsSubmenuOpen],
  );

  const updateCustomViews = useCallback(
    (updater: (prev: CustomView[]) => CustomView[]) => {
      setCustomViews((prev) => {
        const next = updater(prev);
        // Server-backed mode persists views to the API, not localStorage; only the
        // device-local *ordering* is mirrored to localStorage (handled separately).
        if (next !== prev && !isServerBacked && typeof window !== 'undefined') {
          try {
            localStorage.setItem(
              getStorageKey(storageIdentity, STORAGE_SUFFIX.customViews),
              JSON.stringify(next),
            );
          } catch {}
        }
        if (next !== prev && isServerBacked && orderKey) {
          writeViewOrder(
            orderKey,
            next.map((v) => v.id),
          );
        }
        return next;
      });
    },
    [storageIdentity, isServerBacked, setCustomViews, orderKey],
  );

  const updateActiveViewId = useCallback(
    (id: string | null) => {
      dispatchTableView({ type: 'set-active-view', activeViewId: id });
      if (typeof window === 'undefined') return;
      const key = getStorageKey(storageIdentity, STORAGE_SUFFIX.activeView);
      try {
        if (id) localStorage.setItem(key, id);
        else localStorage.removeItem(key);
      } catch {}
    },
    [storageIdentity],
  );

  // Tracks the in-flight list request so a remount / viewKey change aborts the old one
  // and a stale response can't overwrite fresh state.
  const loadAbortRef = useRef<AbortController | null>(null);
  // Re-run the load effect for retries and explicit selections.
  const [viewsReloadToken, reloadViews] = useReducer((token: number) => token + 1, 0);
  const viewsLoadKey = viewKey ? `${viewKey}|${viewsReloadToken}` : 'local-storage';
  const [loadedViewsKey, setLoadedViewsKey] = useState(viewsLoadKey);

  if (loadedViewsKey !== viewsLoadKey) {
    setLoadedViewsKey(viewsLoadKey);
    setViewsLoading(Boolean(viewKey));
    setViewsLoadFailed(false);
  }

  useLayoutEffect(() => {
    void viewsLoadKey;
    viewsAppliedOnceRef.current = !isServerBacked;
  }, [isServerBacked, viewsLoadKey]);

  // One-time, best-effort migration of account-scoped localStorage views into the server store the first
  // time a table gains a `viewKey`. Without it, existing users would lose the custom views they
  // created before the upgrade (server mode ignores the legacy title-slug key and hides clipboard
  // import). A per-`viewKey` sentinel tracks progress ('pending' → 'done'): a view is removed from
  // localStorage only once uploaded, and the sentinel reaches 'done' only after EVERY view is
  // uploaded — so a transient create failure retries the leftovers on a later load instead of
  // stranding the data behind a set sentinel. Returns true when it uploaded anything (re-list).
  const migrateLegacyViews = useCallback(
    async (key: string, noOwnViews: boolean, signal: AbortSignal): Promise<boolean> => {
      if (typeof window === 'undefined') return false;
      const currentColumns = columnsRef.current;
      if (!scope || !currentColumns) return false;
      const sentinelKey = `praetor_table_viewsmigrated_${orderKey ?? slugify(key)}`;
      const legacyKey = getStorageKey(storageIdentity, STORAGE_SUFFIX.customViews);
      let state: string | null = null;
      try {
        state = localStorage.getItem(sentinelKey);
      } catch {
        return false;
      }
      if (state === 'done') return false;

      let legacy: CustomView[] = [];
      try {
        legacy = parseStoredViews(localStorage.getItem(legacyKey));
      } catch {}

      if (state !== 'pending') {
        // First attempt for this device + viewKey. Nothing to migrate, or the user already has
        // OWN views on the server (migrated on another device) → mark done. Shared-with-me views
        // don't count, so another user's shared view can't suppress migrating local presets.
        if (legacy.length === 0 || !noOwnViews) {
          try {
            localStorage.setItem(sentinelKey, 'done');
          } catch {}
          return false;
        }
        // Commit to migrating: mark 'pending' so a transient upload failure resumes on a later
        // load (ignoring noOwnViews, since we already own this migration) rather than being lost.
        try {
          localStorage.setItem(sentinelKey, 'pending');
        } catch {}
      }

      const activeId = activeViewIdRef.current;
      const uploadResults = await Promise.all(
        legacy.map(async (view) => {
          if (signal.aborted) return { status: 'skipped' as const, view };
          try {
            const dto = await viewsApi.create({
              kind: 'table',
              scopeKey: key,
              name: view.name,
              config: customViewToConfig(normalizeViewForColumns(view, currentColumns)),
            });
            return { status: 'uploaded' as const, view, dto };
          } catch (err) {
            console.error('Failed to migrate a legacy table view', err);
            return { status: 'failed' as const, view };
          }
        }),
      );

      const remaining: CustomView[] = [];
      let uploaded = false;
      for (const result of uploadResults) {
        if (result.status !== 'uploaded') {
          remaining.push(result.view);
          continue;
        }
        uploaded = true;
        // Keep the user's active preset applied after upgrade: re-point the persisted active
        // marker (an old local id) at the new server id so the post-relist guard matches it.
        if (result.view.id === activeId && !signal.aborted) {
          activeViewIdRef.current = result.dto.id;
          updateActiveViewId(result.dto.id);
        }
      }

      try {
        if (remaining.length === 0) {
          localStorage.setItem(sentinelKey, 'done');
          localStorage.removeItem(legacyKey);
        } else {
          // Keep only the not-yet-uploaded views; the 'pending' sentinel stays so a later load
          // retries exactly those.
          localStorage.setItem(legacyKey, JSON.stringify(remaining));
        }
      } catch {}

      return uploaded;
    },
    [activeViewIdRef, columnsRef, storageIdentity, updateActiveViewId, orderKey, scope],
  );

  const applySelectedView = useCallback(
    (view: CustomView | null) => {
      const currentColumns = columnsRef.current;
      const application = view
        ? getViewApplicationForColumns(view, currentColumns)
        : {
            hiddenColIds: new Set(getDefaultHiddenColumnIds(currentColumns)),
            columnOrder: getReorderableColumnIds(currentColumns),
            sortState: null,
            filterState: {},
          };
      clearSaveColumnLayoutTip();
      dispatchTableView({
        type: 'apply-view',
        application: allowColumnHiding
          ? application
          : { ...application, hiddenColIds: new Set<string>() },
      });
      updateActiveViewId(view?.id ?? null);
      setCurrentPage(1);
    },
    [allowColumnHiding, clearSaveColumnLayoutTip, columnsRef, updateActiveViewId, setCurrentPage],
  );

  const tableViewStateRef = useLatestRef(tableViewState);
  const pendingSelection = useRef<{ id: string; state: TableViewState } | null>(null);

  // Server-backed mode: load own + shared views on mount (and on viewKey change / retry).
  // Views are applied client-local ordering and the dangling-active-view guard re-runs once
  // the list resolves. Legacy mode is a no-op here (localStorage hydration happened in state init).
  useEffect(() => {
    void viewsReloadToken;
    const selection = pendingSelection.current;
    if (!isServerBacked || !viewKey || !hasResolvedColumns) return;
    const controller = new AbortController();
    loadAbortRef.current?.abort();
    loadAbortRef.current = controller;
    (async () => {
      try {
        let dtos = await viewsApi.list('table', viewKey, controller.signal);
        if (!selection && !controller.signal.aborted) {
          // One-time migration of pre-upgrade localStorage views (claimed on the first
          // server-backed load); re-list so any uploaded rows show up.
          const migrated = await migrateLegacyViews(
            viewKey,
            !dtos.some((d) => d.access === 'owner'),
            controller.signal,
          );
          if (!controller.signal.aborted && migrated) {
            dtos = await viewsApi.list('table', viewKey, controller.signal);
          }
        }
        if (!controller.signal.aborted) {
          const views = applyViewOrder(
            dtos.map(serverViewToCustomView),
            readViewOrder(orderKey ?? viewKey),
          );
          setServerViewMeta(
            new Map(
              dtos.map((dto) => [
                dto.id,
                { access: dto.access, ownerId: dto.ownerId, ownerName: dto.ownerName },
              ]),
            ),
          );
          setCustomViews(views);
          setViewsLoading(false);
          const preferred = dtos.find((dto) => dto.isDefault)?.id ?? null;
          setDefaultViewId(preferred);
          pendingSelection.current = null;
          viewsAppliedOnceRef.current = true;
          // Refresh the menu, but let a newer sort, filter or layout edit win.
          if (selection && selection.state !== tableViewStateRef.current) return;
          const activeId =
            selection?.id ??
            (skipSavedViewRef.current ? null : (preferred ?? activeViewIdRef.current));
          if (!activeId) return;
          const activeView = views.find((view) => view.id === activeId);
          if (!activeView) {
            if (!selection) updateActiveViewId(null);
            else if (
              selection.state.activeViewId &&
              !views.some((view) => view.id === selection.state.activeViewId)
            ) {
              applySelectedView(null);
            }
            return;
          }
          if (
            (!selection && preferred) ||
            dtos.find((dto) => dto.id === activeId)?.access !== 'owner'
          ) {
            skipNextFilterPersistenceRef.current = true;
          }
          if (selection) applySelectedView(activeView);
          else {
            // Automatic defaults must not replace the user's last explicit selection.
            const application = getViewApplicationForColumns(activeView, columnsRef.current);
            clearSaveColumnLayoutTip();
            dispatchTableView({ type: 'apply-view', application, activeViewId: activeId });
          }
        }
      } catch (err) {
        if (!controller.signal.aborted && !(err instanceof Error && err.name === 'AbortError')) {
          console.error('Failed to load saved views', err);
          setViewsLoading(false);
          setViewsLoadFailed(true);
        }
      }
    })();
    return () => controller.abort();
  }, [
    isServerBacked,
    applySelectedView,
    tableViewStateRef,
    activeViewIdRef,
    skipSavedViewRef,
    clearSaveColumnLayoutTip,
    columnsRef,
    hasResolvedColumns,
    migrateLegacyViews,
    orderKey,
    setCustomViews,
    setServerViewMeta,
    setViewsLoadFailed,
    setViewsLoading,
    updateActiveViewId,
    viewKey,
    viewsReloadToken,
  ]);

  useEffect(
    () => () => {
      loadAbortRef.current?.abort();
    },
    [],
  );

  useEffect(() => {
    if (initialFilterState === undefined && !suppressSavedView) {
      if (!hasSeenInitialFilterStateRef.current) return;
    } else {
      hasSeenInitialFilterStateRef.current = true;
    }
    const next = initialFilterState ?? {};
    if (filterStatesEqual(filterStateRef.current, next)) return;
    dispatchTableView({
      type: 'set-filter-state',
      filterState: next,
      activeViewId: viewsAppliedOnceRef.current ? null : undefined,
    });
    if (viewsAppliedOnceRef.current) {
      if (typeof window !== 'undefined') {
        try {
          localStorage.removeItem(getStorageKey(storageIdentity, STORAGE_SUFFIX.activeView));
        } catch {}
      }
    }
  }, [filterStateRef, initialFilterState, storageIdentity, suppressSavedView]);

  useEffect(() => {
    const previous = filterPersistenceContextRef.current;
    const identityChanged = previous.storageIdentity !== storageIdentity;
    const columnsJustResolved = !previous.hasResolvedColumns && hasResolvedColumns;
    const hasTransientFilters = initialFilterState !== undefined || suppressSavedView;
    const transientFiltersEnded = previous.hasTransientFilters && !hasTransientFilters;
    filterPersistenceContextRef.current = {
      storageIdentity,
      hasResolvedColumns,
      hasTransientFilters,
    };

    if (
      !hasResolvedColumns ||
      (!identityChanged && !columnsJustResolved && !transientFiltersEnded) ||
      hasTransientFilters
    )
      return;

    const next = readPersistedFilterState(storageIdentity, columns);
    skipNextFilterPersistenceRef.current = true;
    if (filterStatesEqual(filterStateRef.current, next)) return;
    dispatchTableView({ type: 'set-filter-state', filterState: next });
  }, [
    columns,
    filterStateRef,
    hasResolvedColumns,
    initialFilterState,
    storageIdentity,
    suppressSavedView,
  ]);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      !hasResolvedColumns ||
      initialFilterState !== undefined ||
      suppressSavedView
    )
      return;
    if (skipNextFilterPersistenceRef.current) {
      skipNextFilterPersistenceRef.current = false;
      return;
    }
    persistFilterState(storageIdentity, filterState);
  }, [filterState, hasResolvedColumns, initialFilterState, storageIdentity, suppressSavedView]);

  const getColId = useCallback(getColumnId, []);

  const isRowActionColumn = useCallback(isTableActionColumn, []);

  const [headerWidths, setHeaderWidths] = useState(() => new Map<string, number>());
  const getColumnMinWidth = useCallback(
    (col: Column<T>) => {
      const headerTextWidth = String(col.header).length * HEADER_TEXT_CHAR_WIDTH;
      if (isRowActionColumn(col)) {
        return Math.max(
          ACTION_COLUMN_WIDTH,
          col.minWidth ?? 0,
          Math.ceil(headerTextWidth + HEADER_CELL_HORIZONTAL_PADDING),
        );
      }

      const measured = headerWidths.get(getColId(col));
      if (measured && col.header) return Math.max(measured, col.minWidth ?? 0);

      const filterWidth = col.disableFiltering
        ? 0
        : HEADER_CONTENT_GAP + HEADER_FILTER_BUTTON_WIDTH;
      return Math.max(
        DEFAULT_MIN_COL_WIDTH,
        col.minWidth ?? 0,
        Math.ceil(
          headerTextWidth +
            HEADER_SORT_BUTTON_HORIZONTAL_PADDING +
            HEADER_SORT_ICON_GAP +
            HEADER_SORT_ICON_WIDTH +
            filterWidth +
            HEADER_CELL_HORIZONTAL_PADDING +
            HEADER_RESIZE_GUTTER_WIDTH,
        ),
      );
    },
    [getColId, headerWidths, isRowActionColumn],
  );

  const validColumnSizing = useMemo(() => {
    const validIds = new Set((columns ?? []).map((col) => getColId(col)));
    return sanitizeColumnWidths(columnSizing, validIds);
  }, [columns, columnSizing, getColId]);

  const clampColumnSizing = useCallback(
    (value: ColumnSizingState) => {
      const validIds = new Set((columns ?? []).map((col) => getColId(col)));
      const next = sanitizeColumnWidths(value, validIds);
      for (const col of columns ?? []) {
        const colId = getColId(col);
        if (next[colId] != null && !col.hidden && !(allowColumnHiding && hiddenColIds.has(colId))) {
          next[colId] = Math.max(next[colId], getColumnMinWidth(col));
        }
      }
      return next;
    },
    [allowColumnHiding, columns, getColId, getColumnMinWidth, hiddenColIds],
  );

  const clampedColumnSizing = useMemo(
    () => clampColumnSizing(validColumnSizing),
    [clampColumnSizing, validColumnSizing],
  );

  const shouldRenderTable = Boolean(columns && data && !isLoading);
  const usesFixedTableLayout = shouldRenderTable;

  // Excludes statically hidden filter-only columns and row actions; sort/filter
  // still target hidden filter-only columns via colsById.
  const gearColumns = useMemo(
    () => columns?.filter((col) => !col.hidden && !isRowActionColumn(col)) ?? [],
    [columns, isRowActionColumn],
  );
  const gearColumnIdSet = useMemo(
    () => new Set(gearColumns.map((col) => getColId(col))),
    [gearColumns, getColId],
  );

  const reorderableColumnIds = useMemo(() => getReorderableColumnIds(columns), [columns]);
  const reorderableColumnIdSet = useMemo(
    () => new Set(reorderableColumnIds),
    [reorderableColumnIds],
  );
  const normalizedColumnOrder = useMemo(
    () => normalizeColumnOrder(columnOrder, reorderableColumnIdSet),
    [columnOrder, reorderableColumnIdSet],
  );
  const showSaveColumnLayoutTip = hasUnsavedColumnLayout({
    orderBaseline: manualColumnOrderBaselineRef.current,
    reorderableColumnIdSet,
    normalizedColumnOrder,
    hiddenBaseline: manualHiddenColIdsBaselineRef.current,
    hiddenColIds,
    gearColumnIdSet,
  });

  const modalColumns = useMemo(
    () =>
      gearColumns.map((col) => ({
        id: getColId(col),
        header: col.header,
        reorderable: isTableReorderableColumn(col),
      })),
    [gearColumns, getColId],
  );

  const activeView = useMemo(
    () => (activeViewId ? (customViews.find((v) => v.id === activeViewId) ?? null) : null),
    [activeViewId, customViews],
  );
  const canCreateView = useAction('access.views.create');
  const isViewCreationDisabled = isServerBacked && (!canCreateView || viewsLoading || viewBusy);

  // Access resolution for the views submenu. In legacy mode every view is fully owned
  // (no server concept of sharing), so gating is permissive. Per-row the submenu derives
  // `owned` (delete/share) and `editable` (rename/re-save) from this.
  const getViewAccess = useCallback(
    (id: string): SavedViewAccess => {
      if (!isServerBacked) return 'owner';
      // Fail closed to least privilege if a server view's metadata isn't resolved yet:
      // never surface owner-only controls (delete/share) for a view we can't vouch for.
      return serverViewMeta.get(id)?.access ?? 'read';
    },
    [isServerBacked, serverViewMeta],
  );

  useEffect(
    () => () => {
      if (copiedTimeoutRef.current) clearTimeout(copiedTimeoutRef.current);
      if (viewErrorTimeoutRef.current) clearTimeout(viewErrorTimeoutRef.current);
    },
    [],
  );

  const showViewError = (msg: string) => {
    setViewError(msg);
    if (viewErrorTimeoutRef.current) clearTimeout(viewErrorTimeoutRef.current);
    viewErrorTimeoutRef.current = setTimeout(() => setViewError(null), VIEW_ERROR_DURATION_MS);
  };

  const normalizeViewForCurrentColumns = (view: CustomView) =>
    normalizeViewForColumns(view, columns);

  const normalizeHiddenColIdsForCurrentColumns = (ids: string[]) =>
    allowColumnHiding
      ? normalizeViewForCurrentColumns({
          id: '',
          name: '',
          hiddenColIds: ids,
          columnOrder: normalizedColumnOrder,
          sortState: null,
          filterState: {},
        }).hiddenColIds
      : [];

  const fontSizeClass = FONT_SIZE_CLASSES[fontSize];

  // Don't overwrite saved sizes with estimates when the manual headers aren't mounted.
  const widthsToPersist = autoFit || !shouldRenderTable ? validColumnSizing : clampedColumnSizing;
  useEffect(() => {
    if (typeof window === 'undefined') return;
    localStorage.setItem(
      getStorageKey(storageIdentity, STORAGE_SUFFIX.colWidths),
      JSON.stringify(widthsToPersist),
    );
  }, [widthsToPersist, storageIdentity]);

  const getValue = useCallback((row: T, col: Column<T>) => {
    if (col.accessorFn) return col.accessorFn(row);
    if (col.accessorKey) return row[col.accessorKey];
    return null;
  }, []);

  // Empty raw values collapse to a single sentinel so the filter list shows
  // one "N/A" entry instead of "", "null", "undefined" duplicates.
  const formatForFilter = useCallback((rawVal: ColumnValue<T>, col: Column<T>): string => {
    if (rawVal === null || rawVal === undefined || rawVal === '') return '';
    return col.filterFormat ? col.filterFormat(rawVal) : String(rawVal);
  }, []);

  const colsById = useMemo(() => {
    const m = new Map<string, Column<T>>();
    for (const col of columns ?? []) {
      m.set(getColId(col), col);
    }
    return m;
  }, [columns, getColId]);

  const legacyFilterIds = useMemo(
    () => new Map((columns ?? []).map((column) => [column, new Set(column.legacyFilterColumnIds)])),
    [columns],
  );
  const matchesFilter = useCallback(
    (row: T, col: Column<T>, values: string[]) => {
      if (values.length === 0) return true;
      const label = formatForFilter(getValue(row, col), col);
      if (col.filterKeys) return values.includes(col.filterKeys.get(label) ?? label);
      const formatted = label.toLowerCase();
      return values.some((value) => {
        const legacy = decodeLegacyFilterValue(value);
        if (!legacy) return formatted === value.toLowerCase();
        return (
          col.legacyFilterAccessorFn &&
          legacyFilterIds.get(col)?.has(legacy.legacyColumnId) &&
          formatForFilter(
            col.legacyFilterAccessorFn(row, legacy.legacyColumnId),
            col,
          ).toLowerCase() === legacy.value.toLowerCase()
        );
      });
    },
    [formatForFilter, getValue, legacyFilterIds],
  );

  const rowsMatchingParents = useCallback(
    (col: Column<T>, filters: FilterState) => {
      const parents = (col.filterParents ?? []).flatMap((id) => {
        const parent = colsById.get(id);
        return parent && filters[id]?.length ? [{ parent, values: filters[id] }] : [];
      });
      const rows = data ?? [];
      return parents.length
        ? rows.filter((row) =>
            parents.every(({ parent, values }) => matchesFilter(row, parent, values)),
          )
        : rows;
    },
    [colsById, data, matchesFilter],
  );

  const filterDependents = useMemo(
    () =>
      (columns ?? [])
        .filter((col) => !col.disableFiltering && col.filterParents?.length)
        .sort((a, b) => (a.filterParents?.length ?? 0) - (b.filterParents?.length ?? 0)),
    [columns],
  );

  // Ordinary sorting changes row order only. Rebuilding the column definitions
  // would invalidate the visible leaves and restart off-page AutoFit measurement.
  const legacySort = sortState?.legacyColId ? sortState : null;
  const tanStackColumns = useMemo<ColumnDef<StandardTableFeatures, T, unknown>[]>(
    () =>
      (columns ?? []).map((col) => {
        const colId = getColId(col);
        const minSize = getColumnMinWidth(col);
        const defaultSize = isRowActionColumn(col) ? minSize : Math.max(DEFAULT_COL_WIDTH, minSize);
        return {
          id: colId,
          accessorFn: (row) => getValue(row, col),
          header: col.header,
          cell: (info) => {
            const row = info.row.original;
            const value = info.getValue() as ColumnValue<T>;
            return renderColumnValue(col, row, value);
          },
          size: Math.max(clampedColumnSizing[colId] ?? defaultSize, minSize),
          minSize,
          enableResizing: !isRowActionColumn(col),
          enableSorting: !col.disableSorting,
          enableColumnFilter: !col.disableFiltering,
          enableHiding: allowColumnHiding && !col.hidden && !isRowActionColumn(col),
          sortFn: (rowA, rowB) => {
            const legacySortColumnId =
              legacySort?.colId === colId &&
              legacySort.legacyColId &&
              col.legacySortColumnIds?.includes(legacySort.legacyColId)
                ? legacySort.legacyColId
                : null;
            const getSortValue = (row: typeof rowA) =>
              legacySortColumnId && col.legacySortAccessorFn
                ? col.legacySortAccessorFn(row.original, legacySortColumnId)
                : row.getValue(colId);
            const valA = getSortValue(rowA);
            const valB = getSortValue(rowB);
            if (typeof valA === 'number' && typeof valB === 'number') {
              return valA - valB;
            }
            const strA = String(valA ?? '').toLowerCase();
            const strB = String(valB ?? '').toLowerCase();
            if (strA < strB) return -1;
            if (strA > strB) return 1;
            return 0;
          },
          filterFn: (row, _columnId, selectedValues) => {
            const selected =
              typeof selectedValues === 'string'
                ? [selectedValues]
                : Array.isArray(selectedValues)
                  ? selectedValues
                  : [];
            return Boolean(
              shouldBypassFilters?.(row.original) || matchesFilter(row.original, col, selected),
            );
          },
        } satisfies ColumnDef<StandardTableFeatures, T, unknown>;
      }),
    [
      clampedColumnSizing,
      columns,
      allowColumnHiding,
      getColId,
      getColumnMinWidth,
      getValue,
      matchesFilter,
      isRowActionColumn,
      shouldBypassFilters,
      legacySort,
    ],
  );

  const sorting = useMemo<SortingState>(
    () => (sortState ? [{ id: sortState.colId, desc: sortState.px === 'desc' }] : []),
    [sortState],
  );

  const columnFilters = useMemo(
    () =>
      suspendColumnFilters ? [] : Object.entries(filterState).map(([id, value]) => ({ id, value })),
    [filterState, suspendColumnFilters],
  );
  const hasActiveFilters = columnFilters.some(({ value }) => value.length > 0);

  const pagination = useMemo<PaginationState>(
    () => ({ pageIndex: currentPage - 1, pageSize: rowsPerPage }),
    [currentPage, rowsPerPage],
  );

  const columnVisibility = useMemo(
    () =>
      Object.fromEntries(
        (columns ?? []).map((col) => {
          const colId = getColId(col);
          if (isRowActionColumn(col)) return [colId, true];
          return [colId, !col.hidden && (!allowColumnHiding || !hiddenColIds.has(colId))];
        }),
      ) as ColumnVisibilityState,
    [allowColumnHiding, columns, getColId, hiddenColIds, isRowActionColumn],
  );

  useLayoutEffect(() => {
    if (autoFit || !shouldRenderTable) return;
    const headers = tableContainerRef.current?.querySelectorAll<HTMLElement>(
      ':scope > table > thead [data-column-header-content]',
    );
    if (!headers?.length) return;

    // The max-content group includes sort/filter controls and gaps. The absolute resize
    // handle shares the right padding. Observe the group, not the column being dragged.
    const measure = () => {
      const widths = new Map<string, number>();
      for (const group of headers) {
        const cell = group.parentElement;
        const id = group.dataset.columnHeaderContent;
        const handle = cell?.querySelector<HTMLElement>('[data-column-resize-handle]');
        if (!cell || !id || !handle) continue;
        const width = parseFloat(getComputedStyle(group).width);
        if (!width) continue;
        const style = getComputedStyle(cell);
        const left = parseFloat(style.paddingLeft) || 0;
        const right = Math.max(parseFloat(style.paddingRight) || 0, handle.offsetWidth);
        widths.set(id, Math.ceil(width + left + right));
      }
      setHeaderWidths((prev) =>
        prev.size === widths.size && [...widths].every(([id, width]) => prev.get(id) === width)
          ? prev
          : widths,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    headers.forEach((group) => observer.observe(group));
    return () => observer.disconnect();
  }, [autoFit, shouldRenderTable, columnVisibility, normalizedColumnOrder]);

  const onSortingChange = useCallback(
    (updater: Updater<SortingState>) => {
      const next = functionalUpdate(updater, sorting);
      const firstSort = next[0];
      dispatchTableView({
        type: 'set-sort-state',
        sortState: firstSort ? { colId: firstSort.id, px: firstSort.desc ? 'desc' : 'asc' } : null,
      });
      updateActiveViewId(null);
    },
    [sorting, updateActiveViewId],
  );

  const onColumnFiltersChange = useCallback(
    (updater: Updater<ColumnFiltersState>) => {
      const next = functionalUpdate(updater, columnFilters);
      const nextFilterState: FilterState = {};
      for (const filter of next) {
        if (Array.isArray(filter.value)) {
          if (filter.value.length > 0) nextFilterState[filter.id] = filter.value;
        } else if (typeof filter.value === 'string' && filter.value.trim().length > 0) {
          nextFilterState[filter.id] = [filter.value];
        }
      }
      for (const col of filterDependents) {
        const id = getColId(col);
        const selected = nextFilterState[id];
        if (
          !selected ||
          !col.filterParents?.some(
            (parentId) => nextFilterState[parentId] !== filterState[parentId],
          )
        )
          continue;
        const rows = rowsMatchingParents(col, nextFilterState);
        const compatible = selected.filter((value) =>
          rows.some((row) => matchesFilter(row, col, [value])),
        );
        if (compatible.length > 0) nextFilterState[id] = compatible;
        else delete nextFilterState[id];
      }
      dispatchTableView({
        type: 'set-filter-state',
        filterState: nextFilterState,
        activeViewId: null,
      });
      setCurrentPage(1);
      if (typeof window !== 'undefined') {
        try {
          localStorage.removeItem(getStorageKey(storageIdentity, STORAGE_SUFFIX.activeView));
        } catch {}
      }
    },
    [
      columnFilters,
      filterDependents,
      filterState,
      getColId,
      matchesFilter,
      rowsMatchingParents,
      setCurrentPage,
      storageIdentity,
    ],
  );

  const clearAllFilters = useCallback(() => {
    onColumnFiltersChange([]);
    setFilterSearchByColumnId({});
  }, [onColumnFiltersChange, setFilterSearchByColumnId]);

  const onPaginationChange = useCallback(
    (updater: Updater<PaginationState>) => {
      const next = functionalUpdate(updater, pagination);
      setCurrentPage(next.pageIndex + 1);
      if (next.pageSize !== rowsPerPage && isTablePageSize(next.pageSize)) {
        setTableUiField('rowsPerPageOverride', { key: rowsKey, value: next.pageSize });
        try {
          localStorage.setItem(rowsKey, String(next.pageSize));
        } catch {}
      }
    },
    [pagination, rowsPerPage, rowsKey, setCurrentPage, setTableUiField],
  );

  const onColumnVisibilityChange = useCallback(
    (updater: Updater<ColumnVisibilityState>) => {
      if (!allowColumnHiding) return;
      const next = functionalUpdate(updater, columnVisibility);
      const nextHiddenColIds = new Set<string>();
      for (const col of gearColumns) {
        const colId = getColId(col);
        if (next[colId] === false) nextHiddenColIds.add(colId);
      }

      const baseline = manualHiddenColIdsBaselineRef.current ?? new Set(hiddenColIds);
      manualHiddenColIdsBaselineRef.current = setMembershipEqual(
        nextHiddenColIds,
        baseline,
        gearColumnIdSet,
      )
        ? null
        : baseline;

      dispatchTableView({
        type: 'apply-column-visibility',
        hiddenColIds: nextHiddenColIds,
      });
      if (typeof window !== 'undefined') {
        try {
          localStorage.removeItem(getStorageKey(storageIdentity, STORAGE_SUFFIX.activeView));
        } catch {}
      }
    },
    [
      allowColumnHiding,
      columnVisibility,
      gearColumnIdSet,
      gearColumns,
      getColId,
      hiddenColIds,
      storageIdentity,
    ],
  );

  const onColumnOrderChange = useCallback(
    (updater: Updater<ColumnOrderState>) => {
      const next = normalizeColumnOrder(
        functionalUpdate(updater, normalizedColumnOrder),
        reorderableColumnIdSet,
      );
      if (columnOrdersEqual(next, normalizedColumnOrder)) return;
      const baseline = normalizeColumnOrder(
        manualColumnOrderBaselineRef.current ?? normalizedColumnOrder,
        reorderableColumnIdSet,
      );
      manualColumnOrderBaselineRef.current = columnOrdersEqual(next, baseline) ? null : baseline;
      dispatchTableView({ type: 'set-column-order', columnOrder: next });
      updateActiveViewId(null);
    },
    [normalizedColumnOrder, reorderableColumnIdSet, updateActiveViewId],
  );

  const onColumnSizingChange = useCallback(
    (updater: Updater<ColumnSizingState>) => {
      setColumnSizing((prev) => {
        const current = clampColumnSizing(prev);
        const next = clampColumnSizing(functionalUpdate(updater, current));
        // TanStack commits the final width on mouseup even if the pointer never moved.
        for (const { id, size } of tanStackColumns) {
          if (id && !Object.hasOwn(current, id) && next[id] === size) {
            delete next[id];
          }
        }
        return next;
      });
    },
    [clampColumnSizing, setColumnSizing, tanStackColumns],
  );

  const tableRows = useMemo(
    () => (shouldRenderTable ? (data ?? []) : []),
    [data, shouldRenderTable],
  );
  const table = useTable({
    features: standardTableFeatures,
    data: tableRows,
    columns: tanStackColumns,
    getRowId,
    onSortingChange,
    onColumnFiltersChange,
    onPaginationChange,
    onColumnVisibilityChange,
    onColumnOrderChange,
    onColumnSizingChange,
    columnResizeMode: 'onChange',
    enableColumnResizing: true,
    autoResetPageIndex: !autoRevealNewRows,
    state: {
      sorting,
      columnFilters,
      pagination,
      columnVisibility,
      columnOrder: normalizedColumnOrder,
      columnSizing: clampedColumnSizing,
    },
  });

  const visibleLeaves = table.getVisibleLeafColumns();
  const visibleColumns = useMemo(
    () => visibleLeaves.flatMap((column) => colsById.get(column.id) ?? []),
    [visibleLeaves, colsById],
  );
  const { processedRows, paginatedRows, totalItems, totalPages } = getTablePagination(
    table,
    shouldRenderTable,
    externalTotalCount,
    rowsPerPage,
  );
  useEffect(() => {
    const previous = previousDataRef.current;
    previousDataRef.current = data;
    if (!autoRevealNewRows || !data || data.length <= (previous?.length ?? 0)) return;

    const rows = table.getPrePaginatedRowModel().rows;
    const last = data[data.length - 1];
    // Expanding a package can insert lines before an unchanged trailing row.
    const previousIds =
      getRowId && previous?.length && getRowId(previous[previous.length - 1]) === getRowId(last)
        ? new Set(previous.map(getRowId))
        : null;
    const visibleIndex = rows.findIndex((row) =>
      previousIds ? !previousIds.has(row.id) : row.original === last,
    );
    if (visibleIndex >= 0) {
      setCurrentPage(Math.floor(visibleIndex / rowsPerPage) + 1);
    }
  }, [autoRevealNewRows, data, getRowId, rowsPerPage, setCurrentPage, table]);

  const { shouldAnchorTrailingActionColumn, hasTrailingSpacer, tableStretches, bodyColSpan } =
    getTrailingColumnLayout(visibleColumns, shouldRenderTable);
  const fixedTableWidth = useMemo(() => {
    if (!usesFixedTableLayout) return undefined;
    return table.getTotalSize();
  }, [table, usesFixedTableLayout]);

  const normalizedMinBodyRows = Math.max(0, minBodyRows);
  const paddingRowCount = Math.max(0, normalizedMinBodyRows - paginatedRows.length);
  const emptyStateMinHeightPx = normalizedMinBodyRows * BODY_ROW_HEIGHT_PX;

  const availablePage = totalPages === 0 ? 1 : Math.min(currentPage, totalPages);
  if (availablePage !== currentPage) setCurrentPage(availablePage);

  // Pre-computed once per data/columns change so each filter popup open is O(1)
  // instead of re-scanning the full dataset on every header re-render.
  const filterOptionsByCol = useMemo(() => {
    const m = new Map<string, string[]>();
    if (!shouldRenderTable || !data || !columns) return m;
    for (const col of columns) {
      if (
        columnVisibility[getColId(col)] === false ||
        col.disableFiltering ||
        col.filterParents?.length
      )
        continue;
      const values = new Set<string>();
      for (const row of data) {
        values.add(formatForFilter(getValue(row, col), col));
      }
      m.set(getColId(col), Array.from(values).sort());
    }
    return m;
  }, [shouldRenderTable, data, columns, columnVisibility, getValue, formatForFilter, getColId]);

  const dependentFilterOptions = useMemo(() => {
    const options = new Map<string, string[]>();
    if (!shouldRenderTable) return options;
    for (const col of filterDependents) {
      if (columnVisibility[getColId(col)] === false) continue;
      const values = new Set(
        rowsMatchingParents(col, filterState).map((row) =>
          formatForFilter(getValue(row, col), col),
        ),
      );
      options.set(getColId(col), [...values].sort());
    }
    return options;
  }, [
    shouldRenderTable,
    columnVisibility,
    filterDependents,
    filterState,
    rowsMatchingParents,
    formatForFilter,
    getValue,
    getColId,
  ]);

  const getFilterOptions = (colId: string) =>
    dependentFilterOptions.get(colId) ?? filterOptionsByCol.get(colId) ?? [];

  const updateFilterSearch = (columnId: string, value: string) => {
    setFilterSearchByColumnId((prev) => ({ ...prev, [columnId]: value }));
  };

  const clearFilterSearch = (columnId: string) => {
    setFilterSearchByColumnId((prev) => {
      const next = { ...prev };
      delete next[columnId];
      return next;
    });
  };

  const resetFilterPage = () => {
    table.setPageIndex(0);
  };

  const renderActionMenuButton = (
    node: ReactNode,
    label: ReactNode,
    key: number,
    MenuItem: ActionMenuItem,
  ) => {
    const labelText = getNodeText(label);
    const element = getElementLike(node);
    const isQuickViewAction = isQuickViewActionElement(element);
    const isAnchorElement =
      element &&
      ((typeof element.type === 'string' && element.type === 'a') ||
        typeof element.props.href === 'string');
    const isButtonElement =
      element &&
      (isQuickViewAction ||
        (typeof element.type === 'string' && element.type === 'button') ||
        element.props.type === 'button' ||
        typeof element.props.onClick === 'function');
    if (!(isAnchorElement || isButtonElement)) {
      return (
        <div
          key={key}
          className="flex min-h-7 items-center gap-2 px-2 py-1 text-xs text-popover-foreground"
        >
          {node}
          {labelText && <span className="whitespace-nowrap">{labelText}</span>}
        </div>
      );
    }

    const props = element.props as {
      'aria-disabled'?: boolean | 'false' | 'true';
      'aria-label'?: string;
      children?: ReactNode;
      disabled?: boolean;
      disabledLabel?: ReactNode;
      href?: string;
      label?: ReactNode;
      onClick?: (event: React.MouseEvent<HTMLElement>) => void;
      rel?: string;
      target?: string;
      title?: string;
      'data-testid'?: string;
    };
    const quickViewLabel = props.href ? props.label : props.disabledLabel;
    const explicitLabel = props['aria-label'] ?? props.title ?? quickViewLabel;
    const testId = props['data-testid'];
    const text =
      labelText ||
      (typeof explicitLabel === 'string' ? explicitLabel : getNodeText(explicitLabel)) ||
      getNodeText(props.children);
    const handleClick = (event: React.MouseEvent<HTMLElement>) => {
      event.stopPropagation();
      setOpenActionMenuRowId(null);
      setOpenContextMenuRowId(null);
      props.onClick?.(event);
    };
    const actionIcon = isQuickViewAction ? (
      <i className="fa-solid fa-up-right-from-square" aria-hidden="true"></i>
    ) : (
      props.children
    );

    const disabled =
      props.disabled ||
      props['aria-disabled'] === true ||
      props['aria-disabled'] === 'true' ||
      (isQuickViewAction && !props.href);
    const actionProps = {
      'aria-label': typeof explicitLabel === 'string' ? explicitLabel : undefined,
      'data-testid': testId,
      onClick: handleClick,
    };
    const content = (
      <>
        <span className={`w-3.5 shrink-0 text-center ${getActionIconClassName(actionIcon)}`}>
          {actionIcon}
        </span>
        {text && <span className="whitespace-nowrap">{text}</span>}
      </>
    );
    return (
      <MenuItem key={key} asChild disabled={disabled} className={ACTION_MENU_BUTTON_CLASSNAME}>
        {isAnchorElement && props.href ? (
          <a
            {...actionProps}
            href={props.href}
            target={props.target ?? (isQuickViewAction ? '_blank' : undefined)}
            rel={props.rel ?? (isQuickViewAction ? 'noopener noreferrer' : undefined)}
          >
            {content}
          </a>
        ) : (
          <button {...actionProps} type="button" disabled={disabled}>
            {content}
          </button>
        )}
      </MenuItem>
    );
  };

  const renderActionMenuItems = (node: ReactNode, MenuItem: ActionMenuItem) => {
    const items: ReactNode[] = [];
    const visit = (current: ReactNode) => {
      if (current === null || current === undefined || typeof current === 'boolean') return;
      if (typeof current === 'string' || typeof current === 'number') return;
      if (Array.isArray(current)) {
        current.forEach(visit);
        return;
      }
      const element = getElementLike(current);
      if (!element) return;

      const props = element.props as {
        children?: ReactNode | (() => ReactNode);
        label?: ReactNode;
      };
      const children = Children.toArray(
        typeof props.children === 'function' ? undefined : props.children,
      );
      const tooltipTrigger = children.find(
        (child) => getElementLike(child)?.type === TooltipTrigger,
      );
      const tooltipContent = children.find(
        (child) => getElementLike(child)?.type === TooltipContent,
      );
      if (tooltipTrigger && tooltipContent) {
        const triggerProps = getElementLike(tooltipTrigger)?.props as
          | { children?: ReactNode }
          | undefined;
        const contentProps = getElementLike(tooltipContent)?.props as
          | { children?: ReactNode }
          | undefined;
        const actionNode = findActionNode(triggerProps?.children);
        if (actionNode) {
          items.push(
            renderActionMenuButton(actionNode, contentProps?.children, items.length, MenuItem),
          );
          return;
        }
      }

      if (props.label !== undefined && typeof props.children === 'function') {
        items.push(renderActionMenuButton(props.children(), props.label, items.length, MenuItem));
        return;
      }

      if (
        isQuickViewActionElement(element) ||
        (typeof element.type === 'string' && element.type === 'button') ||
        (typeof element.type === 'string' && element.type === 'a') ||
        (props as { type?: unknown }).type === 'button' ||
        typeof (props as { href?: unknown }).href === 'string' ||
        typeof (props as { onClick?: unknown }).onClick === 'function'
      ) {
        items.push(renderActionMenuButton(current, undefined, items.length, MenuItem));
        return;
      }

      Children.toArray(props.children as ReactNode).forEach(visit);
    };

    visit(node);
    return items.length > 0 ? items : node;
  };

  const stepFontSize = (delta: -1 | 1) => {
    const idx = FONT_SIZES.indexOf(fontSizeRef.current);
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= FONT_SIZES.length) return;
    const next = FONT_SIZES[targetIdx];
    fontSizeRef.current = next;
    setFontSize(next);
    persistFontSize(next, fontKey);
  };

  // Exports the currently visible columns and the post-filter/sort rows so the
  // CSV mirrors what the user sees (active view, manual filters, hidden cols).
  // Skips columns without an accessor (Actions, etc.) - they render UI from
  // `cell` and have no scalar value to serialize.
  const handleExportToCsv = () => {
    if (onExportCsv) {
      void onExportCsv();
      return;
    }
    const exportColumns = visibleColumns.filter(
      (c) => c.accessorKey != null || c.accessorFn != null,
    );
    const rows = [
      exportColumns.map((c) => c.header),
      ...processedRows.map((row) =>
        exportColumns.map((col) => formatForFilter(getValue(row.original, col), col)),
      ),
    ];
    downloadCsv(rows, `${slugify(title)}_${getLocalDateString()}.csv`);
  };

  const reorderColumn = useCallback(
    (fromId: string, toId: string, position: DropPosition) => {
      if (fromId === toId) return;
      table.setColumnOrder((current) => {
        const order = normalizeColumnOrder(current, reorderableColumnIdSet);
        return reorderRelative(order, order.indexOf(fromId), order.indexOf(toId), position);
      });
    },
    [reorderableColumnIdSet, table],
  );

  const moveColumnByDelta = useCallback(
    (columnId: string, delta: number) => {
      table.setColumnOrder((current) => {
        const order = normalizeColumnOrder(current, reorderableColumnIdSet);
        return moveByDelta(order, order.indexOf(columnId), delta);
      });
    },
    [reorderableColumnIdSet, table],
  );

  const resetColumnVisibility = () => {
    setTableUiField('autoFit', false);
    table.setColumnVisibility(
      Object.fromEntries(getDefaultHiddenColumnIds(columns).map((id) => [id, false])),
    );
    table.setColumnOrder(reorderableColumnIds);
    clearSaveColumnLayoutTip();
  };

  const applyView = (view: CustomView) => {
    setViewsSubmenuOpen(false);
    setGearOpen(false);
    if (isServerBacked) {
      // The menu is a snapshot. Recheck access even for the currently active view.
      pendingSelection.current = { id: view.id, state: tableViewState };
      reloadViews();
    } else if (view.id !== activeViewId) {
      applySelectedView(view);
    }
  };

  const reloadServerViews = () => {
    viewsAppliedOnceRef.current = false;
    reloadViews();
  };

  // A 403 means the caller's permission was downgraded mid-session; reload so the row
  // self-corrects (the helper still surfaces the inline error for this attempt).
  const handleViewCrudError = (err: unknown, messageKey: string) => {
    console.error('View operation failed', err);
    showViewError(t(messageKey));
    if (err instanceof ApiError && err.status === 403) reloadServerViews();
  };

  // Legacy mode is synchronous (localStorage). Server mode persists optimistically and
  // reverts on failure. Returns a promise so the modal can stay closed only after success.
  const saveView = async ({
    name,
    hiddenColIds,
    columnOrder: requestedColumnOrder,
  }: Pick<CustomView, 'name' | 'hiddenColIds' | 'columnOrder'>) => {
    const hidden = normalizeHiddenColIdsForCurrentColumns(hiddenColIds);
    const savedColumnOrder = normalizeColumnOrder(requestedColumnOrder, reorderableColumnIdSet);
    const editingView = modalState?.kind === 'edit' ? modalState.view : null;
    const editingId = editingView?.id ?? null;
    // The modal edits name, visibility, and order. Keep the view's own sort/filter when editing
    // rather than snapshotting the live table state; a new view snapshots the current state.
    const savedSortState = editingView ? editingView.sortState : sortState;
    const savedFilterState = editingView ? editingView.filterState : filterState;

    const applySavedColumnLayout = () => {
      dispatchTableView({ type: 'set-hidden-columns', hiddenColIds: new Set(hidden) });
      dispatchTableView({ type: 'set-column-order', columnOrder: savedColumnOrder });
      clearSaveColumnLayoutTip();
    };

    if (!isServerBacked) {
      if (editingId) {
        updateCustomViews((prev) =>
          prev.map((v) =>
            v.id === editingId
              ? {
                  ...v,
                  name,
                  hiddenColIds: hidden,
                  columnOrder: savedColumnOrder,
                  sortState: savedSortState,
                  filterState: savedFilterState,
                }
              : v,
          ),
        );
        if (activeViewId === editingId) {
          applySavedColumnLayout();
        }
      } else {
        const newView: CustomView = {
          id: generateViewId(),
          name,
          hiddenColIds: hidden,
          columnOrder: savedColumnOrder,
          sortState,
          filterState,
        };
        updateCustomViews((prev) => [...prev, newView]);
        updateActiveViewId(newView.id);
        applySavedColumnLayout();
      }
      setModalState(null);
      return;
    }

    if (!viewKey || viewBusy) return;
    const config = customViewToConfig({
      hiddenColIds: hidden,
      columnOrder: savedColumnOrder,
      sortState: savedSortState,
      filterState: savedFilterState,
    });
    setViewBusy(true);
    try {
      if (editingId && editingView) {
        // Compare against the normalized snapshot that opened the modal. A rename
        // must not submit its stale layout, sort or filters to the shared view.
        const previousHidden = new Set(editingView.hiddenColIds);
        const layoutChanged =
          (allowColumnHiding &&
            (hidden.length !== previousHidden.size ||
              hidden.some((id) => !previousHidden.has(id)))) ||
          savedColumnOrder.length !== editingView.columnOrder.length ||
          savedColumnOrder.some((id, index) => id !== editingView.columnOrder[index]);
        if (!layoutChanged && name === editingView.name) {
          setModalState(null);
          return;
        }
        const dto = await viewsApi.update(editingId, {
          ...(name !== editingView.name && { name }),
          ...(layoutChanged && { config }),
        });
        const updated = serverViewToCustomView(dto);
        updateCustomViews((prev) => prev.map((v) => (v.id === editingId ? updated : v)));
        rememberServerViewMeta(dto);
        if (activeViewId === editingId) {
          const current = getViewApplicationForColumns(updated, columns);
          if (allowColumnHiding)
            dispatchTableView({ type: 'set-hidden-columns', hiddenColIds: current.hiddenColIds });
          dispatchTableView({ type: 'set-column-order', columnOrder: current.columnOrder });
          clearSaveColumnLayoutTip();
        }
      } else {
        const dto = await createView(
          { kind: 'table', scopeKey: viewKey, name, config },
          modalState ?? undefined,
        );
        const created = serverViewToCustomView(dto);
        updateCustomViews((prev) =>
          prev.some((v) => v.id === created.id) ? prev : [...prev, created],
        );
        rememberServerViewMeta(dto);
        updateActiveViewId(created.id);
        applySavedColumnLayout();
      }
      setModalState(null);
    } catch (err) {
      // Modal stays open on failure so the user can retry without losing input.
      handleViewCrudError(err, 'views.saveFailed');
    } finally {
      setViewBusy(false);
    }
  };

  const toggleDefault = async (id: string) => {
    if (viewBusy) return;
    const next = defaultViewId === id ? null : id;
    setViewBusy(true);
    try {
      if (isServerBacked) await viewsApi.setDefault(id, next !== null);
      else if (localDefaultKey) {
        if (next) localStorage.setItem(localDefaultKey, next);
        else localStorage.removeItem(localDefaultKey);
      }
      setDefaultViewId(next);
    } catch (err) {
      handleViewCrudError(err, 'views.saveFailed');
      if (err instanceof ApiError && err.status === 404) reloadServerViews();
    } finally {
      setViewBusy(false);
    }
  };

  const deleteView = async (id: string) => {
    if (!isServerBacked) {
      updateCustomViews((prev) => prev.filter((v) => v.id !== id));
      if (defaultViewId === id) void toggleDefault(id);
      if (activeViewId === id) updateActiveViewId(null);
      return;
    }

    if (viewBusy) return;
    // Optimistic removal; restore the snapshot if the request rejects.
    const snapshot = customViews;
    const wasActive = activeViewId === id;
    updateCustomViews((prev) => prev.filter((v) => v.id !== id));
    if (wasActive) updateActiveViewId(null);
    setViewBusy(true);
    try {
      await viewsApi.remove(id);
      if (defaultViewId === id) setDefaultViewId(null);
      setServerViewMeta((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Map(prev);
        next.delete(id);
        return next;
      });
    } catch (err) {
      // Restore through updateCustomViews so the device-local ordering is rewritten too.
      updateCustomViews(() => snapshot);
      if (wasActive) updateActiveViewId(id);
      handleViewCrudError(err, 'views.deleteFailed');
    } finally {
      setViewBusy(false);
    }
  };

  // Fork the current view into a brand-new owned copy. The escape hatch that lets a
  // read recipient get an editable view of their own.
  const duplicateView = async (view: CustomView) => {
    if (!isServerBacked || !viewKey || viewBusy) return;
    const config = customViewToConfig(normalizeViewForCurrentColumns(view));
    setViewBusy(true);
    try {
      const dto = await copyView(
        {
          kind: 'table',
          scopeKey: viewKey,
          name: view.name,
          config,
        },
        view,
      );
      const created = serverViewToCustomView(dto);
      updateCustomViews((prev) =>
        prev.some((v) => v.id === created.id) ? prev : [...prev, created],
      );
      rememberServerViewMeta(dto);
    } catch (err) {
      handleViewCrudError(err, 'views.saveFailed');
    } finally {
      setViewBusy(false);
    }
  };

  const moveViewByDelta = (id: string, delta: number) => {
    updateCustomViews((prev) =>
      moveByDelta(
        prev,
        prev.findIndex((v) => v.id === id),
        delta,
      ),
    );
  };

  const reorderViews = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    updateCustomViews((prev) => {
      const fromIdx = prev.findIndex((v) => v.id === fromId);
      const toIdx = prev.findIndex((v) => v.id === toId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      return reorderDropAbove(prev, fromIdx, toIdx);
    });
  };

  const exportView = async (view: CustomView) => {
    const payload = {
      name: view.name,
      hiddenColIds: view.hiddenColIds,
      columnOrder: view.columnOrder,
      sortState: view.sortState,
      filterState: view.filterState,
    };
    const ok = await writeTextToClipboard(JSON.stringify(payload));
    if (!ok) {
      showViewError(t('table.viewCopyFailed'));
      return;
    }
    setCopiedViewId(view.id);
    if (copiedTimeoutRef.current) clearTimeout(copiedTimeoutRef.current);
    copiedTimeoutRef.current = setTimeout(() => setCopiedViewId(null), COPIED_FEEDBACK_DURATION_MS);
  };

  // Returns null on success, an i18n key on failure so callers can decide
  // whether to show the message inline (paste modal) or in the submenu.
  const importViewFromText = (text: string): string | null => {
    if (text.length > IMPORT_PAYLOAD_MAX_BYTES) return 'table.viewImportTooLarge';
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return 'table.viewImportFailed';
    }
    if (!isValidImportedView(parsed)) return 'table.viewImportFailed';
    const newView: CustomView = {
      id: generateViewId(),
      name: parsed.name,
      hiddenColIds: parsed.hiddenColIds,
      columnOrder: parseColumnOrder(parsed.columnOrder),
      sortState: parseSortState(parsed.sortState),
      filterState: parseFilterState(parsed.filterState),
    };
    updateCustomViews((prev) => [...prev, newView]);
    return null;
  };

  const importView = async () => {
    const result = await readTextFromClipboard();
    if (!result.ok) {
      // Permission denied is recoverable by manual paste; unavailable
      // (non-secure context, no API) is also handled by the paste modal.
      setPasteText('');
      setPasteError(null);
      setPasteModalOpen(true);
      setViewsSubmenuOpen(false);
      return;
    }
    const errKey = importViewFromText(result.text);
    if (errKey) showViewError(t(errKey));
    else setViewError(null);
  };

  const submitPasteImport = () => {
    const trimmed = pasteText.trim();
    if (!trimmed) {
      setPasteError(t('table.viewImportFailed'));
      return;
    }
    const errKey = importViewFromText(trimmed);
    if (errKey) {
      setPasteError(t(errKey));
      return;
    }
    setPasteModalOpen(false);
    setPasteText('');
    setPasteError(null);
  };

  const closePasteModal = () => {
    setPasteModalOpen(false);
    setPasteText('');
    setPasteError(null);
  };

  const renderInternalFooter = () => (
    <StandardTablePagination
      currentPage={currentPage}
      totalPages={totalPages}
      rowsPerPage={rowsPerPage}
      onPageSizeChange={(pageSize) => table.setPagination({ pageIndex: 0, pageSize })}
      onPrevious={() => table.previousPage()}
      onNext={() => table.nextPage()}
    />
  );

  return {
    sorting,
    t,
    title,
    totalLabel,
    headerExtras,
    headerAction,
    allowColumnHiding,
    isExporting,
    showExport,
    hasCustomCsvExport: onExportCsv != null,
    showConfigurationControls,
    containerClassName,
    tableContainerClassName,
    popupZIndex,
    externalFooter,
    footerClassName,
    children,
    emptyState,
    loadingState,
    data,
    columns,
    getRowProps,
    rowClassName,
    disabledRow,
    onRowClick,
    tableContainerRef,
    totalItems,
    shouldRenderTable,
    processedRows,
    handleExportToCsv,
    hasActiveFilters,
    clearAllFilters,
    showSaveColumnLayoutTip,
    isViewCreationDisabled,
    stepFontSize,
    autoFit,
    toggleAutoFit: () => setTableUiField('autoFit', (active) => !active),
    visibleColumns,
    getValue,
    fontSize,
    gearOpen,
    handleGearOpenChange,
    activeView,
    table,
    colsById,
    reorderColumn,
    moveColumnByDelta,
    resetColumnVisibility,
    viewsSubmenuOpen,
    setViewsSubmenuOpen,
    customViews,
    isServerBacked,
    viewsLoading,
    viewsLoadFailed,
    reloadServerViews,
    copiedViewId,
    dragOverViewId,
    draggingViewId,
    setDraggingViewId,
    setDragOverViewId,
    reorderViews,
    moveViewByDelta,
    applyView,
    setGearOpen,
    getViewAccess,
    serverViewMeta,
    viewBusy,
    setModalState,
    normalizeViewForCurrentColumns,
    duplicateView,
    exportView,
    setShareModalView,
    deleteView,
    importView,
    viewError,
    fixedTableWidth,
    tableStretches,
    shouldAnchorTrailingActionColumn,
    hasTrailingSpacer,
    isRowActionColumn,
    getColumnMinWidth,
    getColId,
    getFilterOptions,
    filterSearchByColumnId,
    updateFilterSearch,
    clearFilterSearch,
    resetFilterPage,
    paginatedRows,
    openActionMenuRowId,
    setOpenActionMenuRowId,
    openContextMenuRowId,
    setOpenContextMenuRowId,
    fontSizeClass,
    renderActionMenuItems,
    paddingRowCount,
    bodyColSpan,
    emptyStateMinHeightPx,
    renderInternalFooter,
    modalState,
    saveView,
    modalColumns,
    hiddenColIds,
    normalizedColumnOrder,
    shareModalView,
    pasteModalOpen,
    closePasteModal,
    pasteError,
    pasteText,
    setPasteText,
    setPasteError,
    submitPasteImport,
    activeViewId,
    defaultViewId,
    toggleDefault,
    canSetDefault: isServerBacked || Boolean(localDefaultKey),
  };
};

type StandardTableController<T extends object> = ReturnType<typeof useStandardTableController<T>>;
type StandardTableHeaderInstance<T extends object> = ReturnType<
  StandardTableController<T>['table']['getHeaderGroups']
>[number]['headers'][number];
type StandardTableRowInstance<T extends object> =
  StandardTableController<T>['paginatedRows'][number];

const StandardTable = <T extends object>(props: StandardTableProps<T>) => {
  const userId = useContext(CurrentUserIdContext);
  // Tabs can reuse this component. Reset the controller and cancel pending loads
  // when the principal or saved-view namespace changes.
  const identity = props.viewKey ?? props.persistenceKey ?? props.title;
  const waitingForLocalColumns = !props.viewKey && props.columns === undefined;
  return (
    <TableInstance
      key={JSON.stringify([
        userId,
        Boolean(props.viewKey),
        identity,
        props.localDefaultScope,
        waitingForLocalColumns,
      ])}
      {...props}
    />
  );
};

const TableInstance = <T extends object>(props: StandardTableProps<T>) => {
  // react-doctor-disable-next-line react-doctor/no-impure-state-updater -- Custom-hook invocation is misclassified as a state updater.
  const controller = useStandardTableController(props);
  return (
    <StandardTablePopupZIndexContext.Provider value={props.popupZIndex}>
      <StandardTableLayout controller={controller} />
    </StandardTablePopupZIndexContext.Provider>
  );
};

const StandardTableLayout = <T extends object>({
  controller,
}: {
  controller: StandardTableController<T>;
}) => (
  <div className={`w-full min-w-0 space-y-3 ${controller.containerClassName ?? ''}`.trim()}>
    <StandardTableHeader controller={controller} />
    <StandardTableShell controller={controller} />
    <StandardTableFooter controller={controller} />
    <StandardTableModals controller={controller} />
  </div>
);

const StandardTableHeader = <T extends object>({
  controller,
}: {
  controller: StandardTableController<T>;
}) => {
  const { t, title, totalItems, totalLabel, headerExtras, headerAction, data, columns } =
    controller;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <h4 className="text-sm font-medium text-muted-foreground">{title}</h4>
        {typeof totalItems === 'number' && (
          <span className="inline-flex items-center rounded-md border border-border bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
            {totalItems} {totalLabel || t('table.total')}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {headerExtras}
        {headerAction}
        {data != null && columns != null && <StandardTableToolbar controller={controller} />}
      </div>
    </div>
  );
};

const StandardTableToolbar = <T extends object>({
  controller,
}: {
  controller: StandardTableController<T>;
}) => {
  const tableExport = useAction('access.tables.export');
  const reportExport = useAction('reports.time_report.export');
  const {
    t,
    handleExportToCsv,
    processedRows,
    showSaveColumnLayoutTip,
    isViewCreationDisabled,
    setModalState,
    hasActiveFilters,
    clearAllFilters,
    stepFontSize,
    fontSize,
    isExporting,
    hasCustomCsvExport,
    showConfigurationControls,
  } = controller;

  return (
    <>
      {showConfigurationControls && showSaveColumnLayoutTip && (
        <StandardTableToolbarButton
          label={t('table.saveColumnOrderTip')}
          icon={<Lightbulb className="size-3.5" aria-hidden="true" />}
          onClick={() => setModalState({ kind: 'create' })}
          disabled={isViewCreationDisabled}
          active
          text={t('table.saveColumnOrder')}
        />
      )}
      {hasActiveFilters && (
        <StandardTableToolbarButton
          label={t('table.clearFilters')}
          icon={<FilterX className="size-3.5" aria-hidden="true" />}
          onClick={clearAllFilters}
          text={t('table.clearFilters')}
        />
      )}
      {controller.showExport && (hasCustomCsvExport ? reportExport : tableExport) && (
        <StandardTableToolbarButton
          label={t('table.exportToCsv')}
          iconClass="fa-file-export"
          onClick={handleExportToCsv}
          disabled={isExporting || (!hasCustomCsvExport && processedRows.length === 0)}
          text={t('table.export')}
        />
      )}
      <StandardTableToolbarButton
        label={t('table.autoFitColumns')}
        icon={<MoveHorizontal className="size-3.5" aria-hidden="true" />}
        pressed={controller.autoFit}
        onClick={controller.toggleAutoFit}
      />
      <StandardTableToolbarButton
        label={t('table.decreaseFont')}
        icon={<ZoomOut className="size-3.5" aria-hidden="true" />}
        onClick={() => stepFontSize(-1)}
        disabled={fontSize === 'xs'}
      />
      <StandardTableToolbarButton
        label={t('table.increaseFont')}
        icon={<ZoomIn className="size-3.5" aria-hidden="true" />}
        onClick={() => stepFontSize(1)}
        disabled={fontSize === 'base'}
      />
      {showConfigurationControls && <StandardTableColumnSettingsMenu controller={controller} />}
    </>
  );
};

const StandardTableColumnSettingsMenu = <T extends object>({
  controller,
}: {
  controller: StandardTableController<T>;
}) => {
  const { t, gearOpen, handleGearOpenChange, activeView, resetColumnVisibility } = controller;

  return (
    <DropdownMenu open={gearOpen} onOpenChange={handleGearOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          aria-label={t('table.columnSettings')}
          variant="outline"
          size="sm"
          className={`${TABLE_CONTROL_BUTTON_CLASSNAME} data-[state=open]:border-border data-[state=open]:bg-accent data-[state=open]:text-accent-foreground focus-visible:ring-0`}
        >
          {t('table.columns')}
          <i className="fa-solid fa-chevron-down text-xs" aria-hidden="true"></i>
        </Button>
      </DropdownMenuTrigger>
      <StandardTableDropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel
          className="truncate text-xs"
          title={activeView ? activeView.name : undefined}
        >
          {activeView ? `${t('table.columns')} · ${activeView.name}` : t('table.columns')}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <StandardTableColumnItems controller={controller} />
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={(e) => {
            e.preventDefault();
            resetColumnVisibility();
          }}
          className="text-xs"
        >
          <i className="fa-solid fa-rotate-left text-[10px]" aria-hidden="true"></i>
          <span>{t('table.resetColumns')}</span>
        </DropdownMenuItem>
        <StandardTableViewsSubmenu controller={controller} />
      </StandardTableDropdownMenuContent>
    </DropdownMenu>
  );
};

const StandardTableColumnItems = <T extends object>({
  controller,
}: {
  controller: StandardTableController<T>;
}) => {
  const { table, colsById, normalizedColumnOrder, moveColumnByDelta, reorderColumn, t } =
    controller;
  const [dragging, setDragging] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const clearDrag = () => {
    setDragging(null);
    setTarget(null);
  };
  const visibleCount = table.getVisibleLeafColumns().filter((column) => column.getCanHide()).length;

  return (
    <div className="max-h-64 overflow-y-auto">
      {table.getAllLeafColumns().map((column) => {
        const { id } = column;
        const source = colsById.get(id);
        if (!source) return null;
        const movable = isTableReorderableColumn(source);
        if (!movable && !column.getCanHide()) return null;
        const visible = column.getIsVisible();
        const lastVisible = visibleCount === 1 && visible;
        const label = `${t('table.reorderColumnHandle')}: ${source.header}`;
        const canDrop = movable && dragging !== null && dragging !== id;
        const drop =
          canDrop && target === id
            ? getDirectionalDropPosition(normalizedColumnOrder, dragging, id)
            : null;
        return (
          <div
            key={id}
            className={`flex items-center ${drop === 'before' ? 'shadow-[inset_0_2px_var(--primary)]' : drop === 'after' ? 'shadow-[inset_0_-2px_var(--primary)]' : ''}`}
            data-column-drop-position={drop ?? undefined}
            onDragOver={(event) => {
              if (!canDrop) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              setTarget(id);
            }}
            onDragLeave={(event) => {
              if (
                event.relatedTarget instanceof Node &&
                event.currentTarget.contains(event.relatedTarget)
              )
                return;
              if (target === id) setTarget(null);
            }}
            onDrop={(event) => {
              if (!canDrop) return;
              event.preventDefault();
              reorderColumn(
                dragging,
                id,
                getDirectionalDropPosition(normalizedColumnOrder, dragging, id),
              );
              clearDrag();
            }}
          >
            {movable && (
              <DropdownMenuItem
                draggable
                data-column-drag-handle={id}
                title={label}
                aria-label={label}
                aria-keyshortcuts="ArrowLeft ArrowRight Alt+ArrowUp Alt+ArrowDown"
                onSelect={(event) => event.preventDefault()}
                onKeyDown={(event) => {
                  const backward =
                    event.key === 'ArrowLeft' || (event.altKey && event.key === 'ArrowUp');
                  const forward =
                    event.key === 'ArrowRight' || (event.altKey && event.key === 'ArrowDown');
                  if (!backward && !forward) return;
                  event.preventDefault();
                  event.stopPropagation();
                  moveColumnByDelta(id, backward ? -1 : 1);
                }}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('text/plain', id);
                  setDragging(id);
                }}
                onDragEnd={clearDrag}
                className="cursor-grab px-1 text-xs active:cursor-grabbing"
              >
                <GripVertical className="size-4" aria-hidden="true" />
                {!column.getCanHide() && <span className="truncate">{source.header}</span>}
              </DropdownMenuItem>
            )}
            {column.getCanHide() && (
              <DropdownMenuCheckboxItem
                checked={visible}
                disabled={lastVisible}
                onSelect={(event) => {
                  event.preventDefault();
                  if (!lastVisible) column.toggleVisibility(!visible);
                }}
                className="min-w-0 flex-1 text-xs"
              >
                <span className="truncate">{source.header}</span>
              </DropdownMenuCheckboxItem>
            )}
          </div>
        );
      })}
    </div>
  );
};

const StandardTableViewsSubmenu = <T extends object>({
  controller,
}: {
  controller: StandardTableController<T>;
}) => {
  const {
    t,
    viewsSubmenuOpen,
    setViewsSubmenuOpen,
    customViews,
    isServerBacked,
    viewsLoading,
    viewsLoadFailed,
    reloadServerViews,
    isViewCreationDisabled,
    setModalState,
    setGearOpen,
    importView,
    viewError,
  } = controller;

  return (
    <DropdownMenuSub open={viewsSubmenuOpen} onOpenChange={setViewsSubmenuOpen}>
      <DropdownMenuSubTrigger className="text-xs">
        <i className="fa-solid fa-layer-group text-[10px]" aria-hidden="true"></i>
        <span>{t('table.customViews')}</span>
        {customViews.length > 0 && (
          <span className="ml-auto text-xs text-muted-foreground">{customViews.length}</span>
        )}
      </DropdownMenuSubTrigger>
      <StandardTableDropdownMenuSubContent className="w-80">
        <DropdownMenuLabel className="text-xs">{t('table.customViews')}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {isServerBacked && viewsLoading && <StandardTableViewsLoading controller={controller} />}
        {isServerBacked && viewsLoadFailed && !viewsLoading && (
          <StandardTableViewsLoadFailed t={t} onRetry={reloadServerViews} />
        )}
        {!(isServerBacked && (viewsLoading || viewsLoadFailed)) && customViews.length > 0 && (
          <div className="max-h-64 overflow-y-auto p-1">
            {customViews.map((view) => (
              <StandardTableViewRow key={view.id} controller={controller} view={view} />
            ))}
          </div>
        )}
        <DropdownMenuSeparator />
        <div className="flex gap-1 p-1">
          <DropdownMenuItem
            disabled={isViewCreationDisabled}
            onSelect={(e) => {
              e.preventDefault();
              setModalState({ kind: 'create' });
              setGearOpen(false);
            }}
            className="flex-1 justify-center text-xs"
          >
            <i className="fa-solid fa-plus text-[10px]" aria-hidden="true"></i>
            <span>{t('buttons.add')}</span>
          </DropdownMenuItem>
          {!isServerBacked && (
            <DropdownMenuItem
              onSelect={(e) => {
                e.preventDefault();
                void importView();
              }}
              className="flex-1 justify-center text-xs"
            >
              <i className="fa-solid fa-file-import text-[10px]" aria-hidden="true"></i>
              <span>{t('buttons.import')}</span>
            </DropdownMenuItem>
          )}
        </div>
        {viewError && (
          <div role="alert" className="px-2 pb-2 text-center text-xs text-destructive">
            {viewError}
          </div>
        )}
      </StandardTableDropdownMenuSubContent>
    </DropdownMenuSub>
  );
};

const StandardTableViewsLoading = <T extends object>({
  controller,
}: {
  controller: StandardTableController<T>;
}) => (
  <output className="flex items-center justify-center gap-2 px-2 py-3 text-xs text-muted-foreground">
    <i className="fa-solid fa-circle-notch fa-spin text-[10px]" aria-hidden="true"></i>
    <span>{controller.t('views.loadingViews')}</span>
  </output>
);

const StandardTableViewsLoadFailed = ({
  t,
  onRetry,
}: {
  t: (key: string) => string;
  onRetry: () => void;
}) => (
  <div className="flex flex-col items-center gap-2 px-2 py-3 text-center">
    <span role="alert" className="text-xs text-destructive">
      {t('views.loadViewsFailed')}
    </span>
    <Button
      type="button"
      variant="outline"
      size="xs"
      onClick={(e) => {
        e.stopPropagation();
        onRetry();
      }}
    >
      <i className="fa-solid fa-rotate-right text-[10px]" aria-hidden="true"></i>
      {t('views.retry')}
    </Button>
  </div>
);

const StandardTableViewRow = <T extends object>({
  controller,
  view,
}: {
  controller: StandardTableController<T>;
  view: CustomView;
}) => {
  const {
    t,
    activeViewId,
    copiedViewId,
    dragOverViewId,
    draggingViewId,
    setDraggingViewId,
    setDragOverViewId,
    reorderViews,
    moveViewByDelta,
    applyView,
    setGearOpen,
    isServerBacked,
    getViewAccess,
    serverViewMeta,
    viewBusy,
    setModalState,
    normalizeViewForCurrentColumns,
    duplicateView,
    exportView,
    setShareModalView,
    deleteView,
  } = controller;
  const isDefault = view.id === controller.defaultViewId;
  const defaultAction = t(isDefault ? 'table.removeDefaultView' : 'table.setDefaultView');
  const isActive = view.id === activeViewId;
  const isCopied = copiedViewId === view.id;
  const isDragOver = dragOverViewId === view.id && draggingViewId !== view.id;
  const access = getViewAccess(view.id);
  const owned = access === 'owner';
  const editable = access === 'owner' || access === 'write';
  const ownerName = serverViewMeta.get(view.id)?.ownerName;

  return (
    <div
      draggable
      onDragStart={(e) => {
        e.stopPropagation();
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', view.name);
        setDraggingViewId(view.id);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        if (draggingViewId && draggingViewId !== view.id && dragOverViewId !== view.id) {
          setDragOverViewId(view.id);
        }
      }}
      onDragLeave={(e) => {
        e.stopPropagation();
        if (dragOverViewId === view.id) setDragOverViewId(null);
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (draggingViewId) reorderViews(draggingViewId, view.id);
        setDraggingViewId(null);
        setDragOverViewId(null);
      }}
      onDragEnd={() => {
        setDraggingViewId(null);
        setDragOverViewId(null);
      }}
      className={`group flex items-center gap-1 rounded-sm border-t-2 px-1 py-1 text-sm outline-hidden transition-colors ${
        isActive
          ? 'bg-accent text-accent-foreground'
          : 'hover:bg-accent hover:text-accent-foreground'
      } ${isDragOver ? 'border-primary' : 'border-transparent'} ${
        draggingViewId === view.id ? 'opacity-40' : ''
      }`}
    >
      <StandardTableViewDragHandle
        t={t}
        viewId={view.id}
        viewName={view.name}
        onMove={moveViewByDelta}
      />
      <button
        type="button"
        disabled={viewBusy}
        onClick={(e) => {
          e.stopPropagation();
          applyView(view);
        }}
        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        title={view.name}
      >
        {isActive && <i className="fa-solid fa-check shrink-0 text-[10px]" aria-hidden="true"></i>}
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-xs font-medium">{view.name}</span>
          {isServerBacked && !owned && (
            <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
              <ViewOwnerAvatar ownerName={ownerName ?? ''} />
              <span className="shrink-0 rounded-sm border border-border bg-muted px-1 leading-tight font-medium uppercase">
                {access === 'write' ? t('views.permissionWrite') : t('views.permissionRead')}
              </span>
            </span>
          )}
        </span>
      </button>
      {controller.canSetDefault && (
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuItem
              aria-label={defaultAction}
              disabled={viewBusy}
              onSelect={(event) => {
                event.preventDefault();
                void controller.toggleDefault(view.id);
              }}
              className="size-7 justify-center p-0"
            >
              <Star
                className={isDefault ? 'fill-primary text-primary' : 'text-muted-foreground'}
                aria-hidden
              />
            </DropdownMenuItem>
          </TooltipTrigger>
          <StandardTableTooltipContent side="bottom">{defaultAction}</StandardTableTooltipContent>
        </Tooltip>
      )}
      <StandardTableViewActions
        t={t}
        owned={owned}
        editable={editable}
        isCopied={isCopied}
        isServerBacked={isServerBacked}
        viewBusy={viewBusy}
        onEdit={() => {
          setModalState({ kind: 'edit', view: normalizeViewForCurrentColumns(view) });
          setGearOpen(false);
        }}
        onDuplicate={() => {
          void duplicateView(view);
        }}
        onExport={() => {
          void exportView(view);
        }}
        onShare={() => {
          setShareModalView(view);
          setGearOpen(false);
        }}
        onDelete={() => {
          void deleteView(view.id);
        }}
      />
    </div>
  );
};

const StandardTableViewDragHandle = ({
  t,
  viewId,
  viewName,
  onMove,
}: {
  t: (key: string) => string;
  viewId: string;
  viewName: string;
  onMove: (id: string, delta: number) => void;
}) => (
  <button
    type="button"
    title={t('table.reorderViewHandle')}
    aria-label={`${t('table.reorderViewHandle')}: ${viewName}`}
    onClick={(e) => e.stopPropagation()}
    onKeyDown={(e) => {
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        onMove(viewId, -1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        onMove(viewId, 1);
      }
    }}
    className="flex size-6 shrink-0 cursor-move items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-background focus-visible:ring-[3px] focus-visible:ring-ring/50"
  >
    <i className="fa-solid fa-grip-vertical text-[10px]" aria-hidden="true"></i>
  </button>
);

const StandardTableViewActions = ({
  t,
  owned,
  editable,
  isCopied,
  isServerBacked,
  viewBusy,
  onEdit,
  onDuplicate,
  onExport,
  onShare,
  onDelete,
}: {
  t: (key: string) => string;
  owned: boolean;
  editable: boolean;
  isCopied: boolean;
  isServerBacked: boolean;
  viewBusy: boolean;
  onEdit: () => void;
  onDuplicate: () => void;
  onExport: () => void;
  onShare: () => void;
  onDelete: () => void;
}) => {
  const canShare = useAction('access.views.share');
  const canDuplicate = useAction('access.views.create');
  const canEdit = useAction('access.views.update');
  const canDelete = useAction('access.views.delete');
  return (
    <div className="flex shrink-0 items-center gap-0.5 opacity-70 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
      {editable && (!isServerBacked || canEdit) && (
        <DropdownMenuItem
          aria-label={t('table.renameView')}
          disabled={viewBusy}
          onSelect={(e) => {
            e.preventDefault();
            onEdit();
          }}
          className="size-7 justify-center p-0"
        >
          <i className="fa-solid fa-pen text-[10px]" aria-hidden="true"></i>
        </DropdownMenuItem>
      )}
      {isServerBacked ? (
        canDuplicate && (
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuItem
                aria-label={t('views.duplicateView')}
                disabled={viewBusy}
                onSelect={(e) => {
                  e.preventDefault();
                  onDuplicate();
                }}
                className="size-7 justify-center p-0"
              >
                <i className="fa-solid fa-clone text-[10px]" aria-hidden="true"></i>
              </DropdownMenuItem>
            </TooltipTrigger>
            <StandardTableTooltipContent side="bottom">
              {t('views.duplicateView')}
            </StandardTableTooltipContent>
          </Tooltip>
        )
      ) : (
        <DropdownMenuItem
          aria-label={isCopied ? t('table.viewCopied') : t('table.exportView')}
          onSelect={(e) => {
            e.preventDefault();
            onExport();
          }}
          className="size-7 justify-center p-0"
        >
          <i
            className={`fa-solid ${isCopied ? 'fa-check' : 'fa-copy'} text-[10px]`}
            aria-hidden="true"
          ></i>
        </DropdownMenuItem>
      )}
      {isServerBacked && owned && canShare && (
        <DropdownMenuItem
          aria-label={t('views.shareView')}
          disabled={viewBusy}
          onSelect={(e) => {
            e.preventDefault();
            onShare();
          }}
          className="size-7 justify-center p-0"
        >
          <i className="fa-solid fa-share-nodes text-[10px]" aria-hidden="true"></i>
        </DropdownMenuItem>
      )}
      {owned && (!isServerBacked || canDelete) && (
        <DropdownMenuItem
          aria-label={t('table.deleteView')}
          variant="destructive"
          disabled={viewBusy}
          onSelect={(e) => {
            e.preventDefault();
            onDelete();
          }}
          className="size-7 justify-center p-0"
        >
          <i className="fa-solid fa-trash text-[10px]" aria-hidden="true"></i>
        </DropdownMenuItem>
      )}
    </div>
  );
};

const StandardTableShell = <T extends object>({
  controller,
}: {
  controller: StandardTableController<T>;
}) => {
  const { tableContainerRef, tableContainerClassName, shouldRenderTable, loadingState, children } =
    controller;

  return (
    <div
      ref={tableContainerRef}
      className={`rounded-lg border border-border bg-background shadow-sm ${controller.autoFit ? '[contain:inline-size] overflow-x-auto' : ''} ${
        tableContainerClassName ?? 'overflow-x-auto'
      }`}
    >
      {shouldRenderTable ? (
        <StandardTableGrid controller={controller} />
      ) : (
        (loadingState ?? children)
      )}
    </div>
  );
};

const StandardTableGrid = <T extends object>({
  controller,
}: {
  controller: StandardTableController<T>;
}) => {
  const {
    autoFit,
    fixedTableWidth,
    tableStretches,
    data,
    visibleColumns,
    paginatedRows,
    getValue,
    fontSize,
    fontSizeClass,
  } = controller;
  // Native table layout measures the real headers and current page. Only sample
  // if there are additional local rows, including those excluded by a filter.
  // Changing density invalidates off-page measurements without remounting the grid.
  const density = useContext(DensityContext);
  const needsSamples = autoFit && data && data.length > paginatedRows.length;
  const sample = useMemo<AutoFitSample<T> | null>(() => {
    if (!needsSamples || !data) return null;
    const columns = visibleColumns.flatMap((col, index) => {
      if (isTableActionColumn(col)) return [];
      const { paddingClass } = getCellLayout(col, index, visibleColumns.length);
      return [
        {
          id: getColumnId(col),
          className: `${paddingClass} standard-table-value-cell font-normal ${col.className ?? ''}`,
          render: (row: T) => renderColumnValue(col, row, getValue(row, col)),
        },
      ];
    });
    return columns.length ? { data, columns, fontSize, fontSizeClass, density } : null;
  }, [needsSamples, data, visibleColumns, getValue, fontSize, fontSizeClass, density]);
  const [measured, setMeasured] = useState<{
    sample: AutoFitSample<T>;
    widths: Map<string, number>;
  } | null>(null);
  if (measured && measured.sample !== sample) setMeasured(null);

  return (
    <>
      <Table
        className={autoFit ? 'table-auto w-max min-w-full text-left' : 'table-fixed text-left'}
        data-auto-fit={autoFit || undefined}
        style={
          !autoFit && fixedTableWidth
            ? {
                width: tableStretches ? '100%' : `${fixedTableWidth}px`,
                minWidth: tableStretches ? `${fixedTableWidth}px` : undefined,
              }
            : undefined
        }
      >
        <StandardTableColGroup controller={controller} widths={measured?.widths} />
        <StandardTableHeaderRows controller={controller} />
        <StandardTableBodyRows controller={controller} />
      </Table>
      {sample && !measured && <AutoFitMeasure sample={sample} onMeasured={setMeasured} />}
    </>
  );
};

const StandardTableColGroup = <T extends object>({
  controller,
  widths,
}: {
  controller: StandardTableController<T>;
  widths?: Map<string, number>;
}) => {
  const {
    table,
    colsById,
    shouldAnchorTrailingActionColumn,
    hasTrailingSpacer,
    isRowActionColumn,
  } = controller;

  return (
    <colgroup>
      {table.getVisibleLeafColumns().map((column) => {
        const col = colsById.get(column.id);
        const colWidth =
          controller.autoFit && col && !isRowActionColumn(col)
            ? Math.max(widths?.get(column.id) ?? 0, col.autoFitMinWidth ?? col.minWidth ?? 1)
            : column.getSize();
        const needsActionSpacer = shouldAnchorTrailingActionColumn && col && isRowActionColumn(col);
        return (
          <Fragment key={column.id}>
            {needsActionSpacer && <col data-action-spacer style={{ width: 'auto' }} />}
            <col style={{ width: colWidth }} />
          </Fragment>
        );
      })}
      {hasTrailingSpacer && <col data-trailing-spacer style={{ width: 'auto' }} />}
    </colgroup>
  );
};

const StandardTableHeaderRows = <T extends object>({
  controller,
}: {
  controller: StandardTableController<T>;
}) => (
  <TableHeader>
    {controller.table.getHeaderGroups().map((headerGroup) => (
      <TableRow key={headerGroup.id} className="border-border hover:bg-transparent">
        {headerGroup.headers.map((header, colIdx) => (
          <StandardTableHeaderCell
            key={header.id}
            controller={controller}
            header={header}
            colIdx={colIdx}
            headerCount={headerGroup.headers.length}
          />
        ))}
        {controller.hasTrailingSpacer && (
          <TableHead
            aria-hidden="true"
            style={{ width: 'auto', minWidth: 0 }}
            className="h-10 border-border p-0"
          />
        )}
      </TableRow>
    ))}
  </TableHeader>
);

function getCellLayout<T>(col: Column<T>, index: number, count: number) {
  const isActionColumn = isTableActionColumn(col);
  const isStickyRightColumn = col.sticky === 'right' || isActionColumn;
  const isLastColumn = index === count - 1;
  const align = col.align ?? (index === 0 ? 'left' : isLastColumn ? 'right' : undefined);
  const alignClass = align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : '';
  const paddingClass = isActionColumn ? 'px-2' : isLastColumn ? 'pl-3 pr-2' : 'px-3';
  const stickyBorderClass = isActionColumn
    ? STICKY_ACTION_COLUMN_SEPARATOR_CLASS
    : 'border-l border-border';
  return { isActionColumn, isStickyRightColumn, paddingClass, alignClass, stickyBorderClass };
}

const StandardTableHeaderCell = <T extends object>({
  controller,
  header,
  colIdx,
  headerCount,
}: {
  controller: StandardTableController<T>;
  header: StandardTableHeaderInstance<T>;
  colIdx: number;
  headerCount: number;
}) => {
  const {
    colsById,
    getColId,
    shouldAnchorTrailingActionColumn,
    hasTrailingSpacer,
    getColumnMinWidth,
    getFilterOptions,
    filterSearchByColumnId,
    updateFilterSearch,
    clearFilterSearch,
    resetFilterPage,
  } = controller;
  const col = colsById.get(header.column.id);
  if (!col) return null;
  const colId = getColId(col);
  const { isActionColumn, isStickyRightColumn, paddingClass, alignClass, stickyBorderClass } =
    getCellLayout(col, colIdx, headerCount);
  const minColumnWidth = getColumnMinWidth(col);
  const colWidth = Math.max(header.getSize(), minColumnWidth);
  const sorted = header.column.getIsSorted();
  return (
    <Fragment>
      {shouldAnchorTrailingActionColumn && isActionColumn && (
        <TableHead
          aria-hidden="true"
          style={{ width: 'auto', minWidth: 0 }}
          className="h-10 border-border p-0"
        />
      )}
      <TableHead
        style={
          controller.autoFit && !isActionColumn
            ? undefined
            : { width: colWidth, minWidth: minColumnWidth }
        }
        aria-label={isActionColumn ? col.header : undefined}
        className={`relative group h-10 border-border ${
          paddingClass
        } whitespace-nowrap ${isActionColumn && !col.inlineActions ? 'text-center' : alignClass} ${
          isStickyRightColumn ? `sticky right-0 z-20 bg-background ${stickyBorderClass}` : ''
        } ${col.headerClassName || ''}`}
      >
        {isActionColumn ? (
          <StandardTableActionHeader header={header} colId={colId} />
        ) : (
          <StandardTableSortableHeader
            controller={controller}
            header={header}
            col={col}
            colId={colId}
            sorted={sorted}
            filterSearch={filterSearchByColumnId[header.column.id] ?? ''}
            filterOptions={getFilterOptions(header.column.id)}
            onFilterSearchChange={updateFilterSearch}
            onFilterSearchClose={clearFilterSearch}
            onResetPage={resetFilterPage}
          />
        )}
        {!controller.autoFit && (
          <ColumnResizeHandle
            header={header}
            colId={colId}
            colIdx={colIdx}
            headerCount={headerCount}
            shouldAnchorTrailingActionColumn={shouldAnchorTrailingActionColumn}
            isActionColumn={isActionColumn}
            hasTrailingSpacer={hasTrailingSpacer}
          />
        )}
      </TableHead>
    </Fragment>
  );
};

const StandardTableActionHeader = <T extends object>({
  header,
  colId,
}: {
  header: StandardTableHeaderInstance<T>;
  colId: string;
}) => (
  <div data-column-header-content={colId} className="inline-flex w-max items-center gap-1">
    <span
      className="whitespace-nowrap text-sm font-semibold text-foreground"
      data-column-header-label={colId}
    >
      {header.isPlaceholder
        ? null
        : flexRender(header.column.columnDef.header, header.getContext())}
    </span>
  </div>
);

const StandardTableSortableHeader = <T extends object>({
  controller,
  header,
  col,
  colId,
  sorted,
  filterSearch,
  filterOptions,
  onFilterSearchChange,
  onFilterSearchClose,
  onResetPage,
}: {
  controller: StandardTableController<T>;
  header: StandardTableHeaderInstance<T>;
  col: Column<T>;
  colId: string;
  sorted: false | 'asc' | 'desc';
  filterSearch: string;
  filterOptions: string[];
  onFilterSearchChange: (columnId: string, value: string) => void;
  onFilterSearchClose: (columnId: string) => void;
  onResetPage: () => void;
}) => (
  <div data-column-header-content={colId} className="inline-flex w-max items-center gap-1">
    <button
      type="button"
      disabled={!header.column.getCanSort()}
      onClick={header.column.getToggleSortingHandler()}
      className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-sm font-semibold text-foreground outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-100"
    >
      <span className="whitespace-nowrap" data-column-header-label={colId}>
        {header.isPlaceholder
          ? null
          : flexRender(header.column.columnDef.header, header.getContext())}
      </span>
      {sorted === 'asc' ? (
        <ArrowUp className="size-3 shrink-0 transition-colors" aria-hidden="true" />
      ) : sorted === 'desc' ? (
        <ArrowDown className="size-3 shrink-0 transition-colors" aria-hidden="true" />
      ) : (
        <ArrowUpDown className="size-3 shrink-0 transition-colors" aria-hidden="true" />
      )}
    </button>
    <HeaderFilter
      column={header.column}
      sourceColumn={col}
      options={filterOptions}
      filterSearch={filterSearch}
      t={controller.t}
      onFilterSearchChange={onFilterSearchChange}
      onFilterSearchClose={onFilterSearchClose}
      onResetPage={onResetPage}
    />
  </div>
);

const StandardTableBodyRows = <T extends object>({
  controller,
}: {
  controller: StandardTableController<T>;
}) => {
  const { paginatedRows, paddingRowCount, bodyColSpan, emptyState, emptyStateMinHeightPx, t } =
    controller;

  return (
    <TableBody>
      {paginatedRows.length > 0 ? (
        <>
          {paginatedRows.map((tableRow) => (
            <StandardTableDataRow key={tableRow.id} controller={controller} tableRow={tableRow} />
          ))}
          {Array.from({ length: paddingRowCount }).map((_, idx) => (
            <TableRow
              key={`__padding-${idx}`}
              aria-hidden="true"
              className="pointer-events-none hover:bg-transparent"
            >
              <TableCell colSpan={bodyColSpan} className="h-11 p-0" />
            </TableRow>
          ))}
        </>
      ) : (
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={bodyColSpan} className="p-0">
            {emptyState ? (
              <div
                className="flex w-full items-center justify-center"
                style={{ minHeight: emptyStateMinHeightPx }}
              >
                {emptyState}
              </div>
            ) : (
              <Empty style={{ minHeight: emptyStateMinHeightPx }}>
                <EmptyHeader>
                  <EmptyTitle className="text-sm font-medium text-muted-foreground">
                    {t('table.noResults')}
                  </EmptyTitle>
                </EmptyHeader>
              </Empty>
            )}
          </TableCell>
        </TableRow>
      )}
    </TableBody>
  );
};

const StandardTableDataRow = <T extends object>({
  controller,
  tableRow,
}: {
  controller: StandardTableController<T>;
  tableRow: StandardTableRowInstance<T>;
}) => {
  const {
    colsById,
    isRowActionColumn,
    renderActionMenuItems,
    openActionMenuRowId,
    openContextMenuRowId,
    setOpenContextMenuRowId,
    getRowProps,
  } = controller;
  const row = tableRow.original;
  const visibleCells = tableRow.getVisibleCells();
  const rowActionCell = visibleCells.find((cell) => {
    const col = colsById.get(cell.column.id);
    return col ? isRowActionColumn(col) : false;
  });
  const rowActionColumn = rowActionCell ? colsById.get(rowActionCell.column.id) : undefined;
  const rowActionValue = rowActionCell?.getValue() as ColumnValue<T>;
  const rowActionContent = rowActionCell
    ? rowActionColumn?.cell
      ? renderColumnValue(rowActionColumn, row, rowActionValue)
      : flexRender(rowActionCell.column.columnDef.cell, rowActionCell.getContext())
    : null;
  const hasRowActions = !rowActionColumn?.inlineActions && hasActionMenuItems(rowActionContent);
  const isActionMenuOpen = openActionMenuRowId === tableRow.id;
  const isContextMenuOpen = openContextMenuRowId === tableRow.id;
  const rowElement = (
    <StandardTableDataRowElement
      controller={controller}
      tableRow={tableRow}
      rowActionCellId={rowActionCell?.id}
      rowActionContent={rowActionContent}
      hasRowActions={hasRowActions}
      isActionMenuOpen={isActionMenuOpen}
      {...getRowProps?.(row)}
    />
  );

  return hasRowActions ? (
    <ContextMenu onOpenChange={(open) => setOpenContextMenuRowId(open ? tableRow.id : null)}>
      <ContextMenuTrigger
        asChild
        onContextMenu={() => {
          setOpenContextMenuRowId(tableRow.id);
        }}
      >
        {rowElement}
      </ContextMenuTrigger>
      {isContextMenuOpen && (
        <StandardTableContextMenuContent
          forceMount
          data-standard-table-action-menu="true"
          className={ACTION_MENU_CONTENT_CLASSNAME}
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <div className={ACTION_MENU_ITEMS_CLASSNAME}>
            {renderActionMenuItems(rowActionContent, ContextMenuItem)}
          </div>
        </StandardTableContextMenuContent>
      )}
    </ContextMenu>
  ) : (
    rowElement
  );
};

const StandardTableDataRowElement = <T extends object>({
  controller,
  tableRow,
  rowActionCellId,
  rowActionContent,
  hasRowActions,
  isActionMenuOpen,
  ...rowProps
}: {
  controller: StandardTableController<T>;
  tableRow: StandardTableRowInstance<T>;
  rowActionCellId: string | undefined;
  rowActionContent: ReactNode;
  hasRowActions: boolean;
  isActionMenuOpen: boolean;
} & React.ComponentProps<typeof TableRow>) => {
  const {
    disabledRow,
    onRowClick,
    fontSize,
    fontSizeClass,
    rowClassName,
    hasTrailingSpacer,
    setOpenContextMenuRowId,
  } = controller;
  const row = tableRow.original;
  const visibleCells = tableRow.getVisibleCells();

  return (
    <TableRow
      {...rowProps}
      data-standard-table-font-size={fontSize}
      onClick={(event) => {
        rowProps.onClick?.(event);
        if (!event.defaultPrevented && !disabledRow?.(row)) onRowClick?.(row);
      }}
      onContextMenuCapture={(event) => {
        rowProps.onContextMenuCapture?.(event);
        if (hasRowActions) setOpenContextMenuRowId(tableRow.id);
      }}
      onContextMenu={(event) => {
        rowProps.onContextMenu?.(event);
        if (hasRowActions) setOpenContextMenuRowId(tableRow.id);
      }}
      className={`${rowProps.className ?? ''} group border-border transition-colors ${fontSizeClass} ${
        disabledRow?.(row)
          ? 'bg-muted text-muted-foreground opacity-70 hover:bg-muted'
          : `${onRowClick ? 'cursor-pointer' : ''} ${
              rowClassName ? rowClassName(row) : ROW_VALUE_CELL_HOVER_CLASS
            }`
      }`}
    >
      {visibleCells.map((cell, colIdx) => (
        <StandardTableDataCell
          key={cell.id}
          controller={controller}
          cell={cell}
          colIdx={colIdx}
          visibleCellCount={visibleCells.length}
          row={row}
          rowActionCellId={rowActionCellId}
          rowActionContent={rowActionContent}
          hasRowActions={hasRowActions}
          isActionMenuOpen={isActionMenuOpen}
          tableRowId={tableRow.id}
        />
      ))}
      {hasTrailingSpacer && (
        <TableCell
          aria-hidden="true"
          style={{ width: 'auto', minWidth: 0 }}
          className="border-border p-0"
        />
      )}
    </TableRow>
  );
};

const StandardTableDataCell = <T extends object>({
  controller,
  cell,
  colIdx,
  visibleCellCount,
  row,
  rowActionCellId,
  rowActionContent,
  hasRowActions,
  isActionMenuOpen,
  tableRowId,
}: {
  controller: StandardTableController<T>;
  cell: ReturnType<StandardTableRowInstance<T>['getVisibleCells']>[number];
  colIdx: number;
  visibleCellCount: number;
  row: T;
  rowActionCellId: string | undefined;
  rowActionContent: ReactNode;
  hasRowActions: boolean;
  isActionMenuOpen: boolean;
  tableRowId: string;
}) => {
  const {
    t,
    colsById,
    shouldAnchorTrailingActionColumn,
    getColumnMinWidth,
    renderActionMenuItems,
    setOpenActionMenuRowId,
  } = controller;
  const colId = cell.column.id;
  const col = colsById.get(colId);
  if (!col) return null;
  const { isActionColumn, isStickyRightColumn, paddingClass, alignClass, stickyBorderClass } =
    getCellLayout(col, colIdx, visibleCellCount);
  const usesActionMenu = isActionColumn && !col.inlineActions;
  const valueClass = controller.autoFit ? '' : 'max-w-0 overflow-hidden text-ellipsis';
  const minColumnWidth = getColumnMinWidth(col);
  const colWidth = Math.max(cell.column.getSize(), minColumnWidth);
  const rawValue = cell.getValue() as ColumnValue<T>;
  const cellContent =
    isActionColumn && cell.id === rowActionCellId
      ? rowActionContent
      : col.cell
        ? renderColumnValue(col, row, rawValue, controller.sorting[0])
        : flexRender(cell.column.columnDef.cell, cell.getContext());

  return (
    <Fragment>
      {shouldAnchorTrailingActionColumn && isActionColumn && (
        <TableCell
          aria-hidden="true"
          style={{ width: 'auto', minWidth: 0 }}
          className="border-border p-0"
        />
      )}
      <TableCell
        data-standard-table-action-cell={isActionColumn ? 'true' : undefined}
        onDoubleClick={(e) => {
          e.stopPropagation();
          col.onCellDoubleClick?.(row);
        }}
        style={
          controller.autoFit && !isActionColumn
            ? undefined
            : { width: colWidth, minWidth: minColumnWidth }
        }
        className={`${paddingClass} py-2 whitespace-nowrap ${
          isActionColumn ? '' : `standard-table-value-cell font-normal ${valueClass}`
        } ${
          usesActionMenu
            ? `w-auto text-center ${controller.autoFit ? 'px-2!' : ''}`
            : isStickyRightColumn
              ? 'w-auto text-right'
              : `align-middle ${alignClass}`
        } ${
          isStickyRightColumn
            ? `sticky right-0 z-20 bg-background transition-colors ${stickyBorderClass}`
            : ''
        } ${col.className || ''}`}
      >
        {usesActionMenu ? (
          <TableRowActions
            hasRowActions={hasRowActions}
            content={cellContent}
            label={t('table.rowActions')}
            isActionMenuOpen={isActionMenuOpen}
            onOpenChange={(open) => setOpenActionMenuRowId(open ? tableRowId : null)}
            renderItems={() => renderActionMenuItems(cellContent, DropdownMenuItem)}
          />
        ) : (
          cellContent
        )}
      </TableCell>
    </Fragment>
  );
};

const StandardTableFooter = <T extends object>({
  controller,
}: {
  controller: StandardTableController<T>;
}) => {
  const { externalFooter, data, columns, footerClassName, renderInternalFooter } = controller;
  if (!(externalFooter || (data && columns))) return null;

  return (
    <div
      className={`py-1 ${footerClassName ?? 'flex justify-between items-center flex-wrap gap-4'}`}
    >
      {data && columns ? renderInternalFooter() : null}
      {externalFooter}
    </div>
  );
};

const StandardTableModals = <T extends object>({
  controller,
}: {
  controller: StandardTableController<T>;
}) => {
  const { data, columns, isServerBacked, pasteModalOpen } = controller;

  return (
    <>
      {data && columns && <StandardTableCustomViewModal controller={controller} />}
      {isServerBacked && <StandardTableShareViewModal controller={controller} />}
      {data && columns && pasteModalOpen && <StandardTablePasteViewModal controller={controller} />}
    </>
  );
};

const StandardTableCustomViewModal = <T extends object>({
  controller,
}: {
  controller: StandardTableController<T>;
}) => {
  const {
    modalState,
    setModalState,
    saveView,
    modalColumns,
    hiddenColIds,
    normalizedColumnOrder,
    allowColumnHiding,
  } = controller;

  return (
    <CustomViewModal
      key={
        modalState?.kind === 'edit'
          ? `edit-${modalState.view.id}`
          : modalState?.kind === 'create'
            ? 'create'
            : 'closed'
      }
      isOpen={modalState !== null}
      isSaving={controller.viewBusy}
      onClose={() => setModalState(null)}
      onSave={(view) => {
        void saveView(view);
      }}
      columns={modalColumns}
      initialHiddenColIds={allowColumnHiding ? hiddenColIds : new Set<string>()}
      initialColumnOrder={normalizedColumnOrder}
      allowColumnHiding={allowColumnHiding}
      editingView={modalState?.kind === 'edit' ? modalState.view : undefined}
      zIndex={getNestedTableModalZIndex(controller.popupZIndex)}
    />
  );
};

const StandardTableShareViewModal = <T extends object>({
  controller,
}: {
  controller: StandardTableController<T>;
}) => {
  const { shareModalView, setShareModalView } = controller;

  return (
    <ShareViewModal
      isOpen={shareModalView !== null}
      onClose={() => setShareModalView(null)}
      viewId={shareModalView?.id ?? ''}
      viewName={shareModalView?.name ?? ''}
      zIndex={getNestedTableModalZIndex(controller.popupZIndex)}
      popupZIndex={controller.popupZIndex}
    />
  );
};

const StandardTablePasteViewModal = <T extends object>({
  controller,
}: {
  controller: StandardTableController<T>;
}) => {
  const {
    t,
    pasteModalOpen,
    closePasteModal,
    pasteError,
    pasteText,
    setPasteText,
    setPasteError,
    submitPasteImport,
  } = controller;

  return (
    <Modal
      isOpen={pasteModalOpen}
      onClose={closePasteModal}
      ariaLabel={null}
      zIndex={getNestedTableModalZIndex(controller.popupZIndex)}
    >
      <ModalContent size="md">
        <ModalHeader>
          <ModalTitle>
            <i className="fa-solid fa-file-import text-primary"></i>
            {t('table.pasteViewTitle')}
          </ModalTitle>
          <ModalCloseButton onClick={closePasteModal} />
        </ModalHeader>
        <ModalBody className="space-y-3">
          <ModalDescription>{t('table.pasteViewDescription')}</ModalDescription>
          <Field data-invalid={Boolean(pasteError)}>
            <FieldLabel htmlFor="custom-view-import-payload" className="sr-only">
              {t('table.pasteViewTitle')}
            </FieldLabel>
            <Textarea
              id="custom-view-import-payload"
              value={pasteText}
              onChange={(e) => {
                setPasteText(e.target.value);
                if (pasteError) setPasteError(null);
              }}
              placeholder={t('table.pasteViewPlaceholder')}
              rows={6}
              aria-invalid={Boolean(pasteError)}
              className="resize-y font-mono text-xs"
            />
            {pasteError && (
              <FieldError role="alert" className="text-xs">
                {pasteError}
              </FieldError>
            )}
          </Field>
        </ModalBody>
        <ModalFooter>
          <Button type="button" variant="outline" onClick={closePasteModal}>
            {t('table.cancel')}
          </Button>
          <Button
            type="button"
            onClick={submitPasteImport}
            disabled={pasteText.trim().length === 0}
          >
            {t('table.importView')}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};

export default StandardTable;

function resolveRowsPerPage({
  rowsPerPageOverride,
  rowsKey,
  savedRowsPerPage,
  preferredRowsPerPage,
  defaultRowsPerPage,
}: {
  rowsPerPageOverride: { key: string; value: TablePageSize } | null;
  rowsKey: string;
  savedRowsPerPage: number | null;
  preferredRowsPerPage: number | null;
  defaultRowsPerPage: number;
}) {
  return (
    (rowsPerPageOverride?.key === rowsKey ? rowsPerPageOverride.value : savedRowsPerPage) ??
    preferredRowsPerPage ??
    defaultRowsPerPage
  );
}

function hasUnsavedColumnLayout({
  orderBaseline,
  reorderableColumnIdSet,
  normalizedColumnOrder,
  hiddenBaseline,
  hiddenColIds,
  gearColumnIdSet,
}: {
  orderBaseline: ColumnOrderState | null;
  reorderableColumnIdSet: Set<string>;
  normalizedColumnOrder: string[];
  hiddenBaseline: Set<string> | null;
  hiddenColIds: Set<string>;
  gearColumnIdSet: Set<string>;
}) {
  const normalizedManualColumnOrderBaseline = orderBaseline
    ? normalizeColumnOrder(orderBaseline, reorderableColumnIdSet)
    : null;
  const showSaveColumnLayoutTip =
    (normalizedManualColumnOrderBaseline !== null &&
      !columnOrdersEqual(normalizedColumnOrder, normalizedManualColumnOrderBaseline)) ||
    (hiddenBaseline !== null && !setMembershipEqual(hiddenColIds, hiddenBaseline, gearColumnIdSet));
  return showSaveColumnLayoutTip;
}

function getTablePagination<T extends object>(
  table: TanStackTable<StandardTableFeatures, T>,
  shouldRenderTable: boolean,
  externalTotalCount: number | undefined,
  rowsPerPage: number,
) {
  const processedRows = shouldRenderTable ? table.getPrePaginatedRowModel().rows : [];
  const totalItems = externalTotalCount ?? processedRows.length;
  const totalPages = shouldRenderTable ? table.getPageCount() : Math.ceil(totalItems / rowsPerPage);
  const paginatedRows = shouldRenderTable ? table.getRowModel().rows : [];
  return { processedRows, totalItems, totalPages, paginatedRows };
}

function getTrailingColumnLayout<T>(visibleColumns: Column<T>[], shouldRenderTable: boolean) {
  const hasTrailingActionColumn =
    visibleColumns.length > 0 && isTableActionColumn(visibleColumns[visibleColumns.length - 1]);
  const visibleDataColumnCount = visibleColumns.filter((col) => !isTableActionColumn(col)).length;
  const shouldAnchorTrailingActionColumn = hasTrailingActionColumn && visibleDataColumnCount > 1;
  // When there's no anchored trailing action column, append an auto-width spacer cell after the
  // last data column so the table stretches to fill its container instead of leaving dead space,
  // while every real column keeps its concrete width (and its resize handle keeps working).
  const hasTrailingSpacer =
    shouldRenderTable && !shouldAnchorTrailingActionColumn && visibleColumns.length > 0;
  const tableStretches = shouldAnchorTrailingActionColumn || hasTrailingSpacer;
  const bodyColSpan = Math.max(
    visibleColumns.length +
      (shouldAnchorTrailingActionColumn ? 1 : 0) +
      (hasTrailingSpacer ? 1 : 0),
    1,
  );
  return { shouldAnchorTrailingActionColumn, hasTrailingSpacer, tableStretches, bodyColSpan };
}

function TableRowActions({
  hasRowActions,
  content,
  label,
  isActionMenuOpen,
  onOpenChange,
  renderItems,
}: {
  hasRowActions: boolean;
  content: ReactNode;
  label: string;
  isActionMenuOpen: boolean;
  onOpenChange: (open: boolean) => void;
  renderItems: () => ReactNode;
}) {
  if (!hasRowActions)
    return typeof content === 'string' ? (
      <span className="text-muted-foreground">{content}</span>
    ) : null;
  return (
    <DropdownMenu open={isActionMenuOpen} onOpenChange={(open) => onOpenChange(open)}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={label}
          onClick={(event) => event.stopPropagation()}
          className="rounded-lg"
        >
          <Ellipsis aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      {isActionMenuOpen && (
        <StandardTableDropdownMenuContent
          align="end"
          data-standard-table-action-menu="true"
          className={ACTION_MENU_CONTENT_CLASSNAME}
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <div className={ACTION_MENU_ITEMS_CLASSNAME}>{renderItems()}</div>
        </StandardTableDropdownMenuContent>
      )}
    </DropdownMenu>
  );
}

function ColumnResizeHandle<T extends object>({
  header,
  colId,
  colIdx,
  headerCount,
  shouldAnchorTrailingActionColumn,
  isActionColumn,
  hasTrailingSpacer,
}: {
  header: StandardTableHeaderInstance<T>;
  colId: string;
  colIdx: number;
  headerCount: number;
  shouldAnchorTrailingActionColumn: boolean;
  isActionColumn: boolean;
  hasTrailingSpacer: boolean;
}) {
  if (!header.column.getCanResize()) return null;
  const isResizing = header.column.getIsResizing();
  const resizeHandler = header.getResizeHandler();
  const isBeforeActionSpacer =
    shouldAnchorTrailingActionColumn && !isActionColumn && colIdx === headerCount - 2;
  const isBeforeTrailingSpacer = hasTrailingSpacer && colIdx === headerCount - 1;
  return (
    <button
      type="button"
      aria-label="Resize column"
      className="absolute top-0 right-0 z-10 flex h-full w-2 cursor-col-resize touch-none select-none items-center justify-end border-0 bg-transparent p-0"
      data-column-resize-handle={colId}
      onMouseDown={(event) => {
        event.stopPropagation();
        resizeHandler(event);
      }}
      onTouchStart={(event) => {
        event.stopPropagation();
        resizeHandler(event);
      }}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <span
        data-column-resize-line={colId}
        className={`h-5 w-px rounded-full transition-colors ${
          isBeforeActionSpacer || isBeforeTrailingSpacer
            ? 'bg-transparent'
            : isResizing
              ? 'bg-primary'
              : 'bg-border group-hover:bg-primary/40'
        }`}
      />
    </button>
  );
}

export const StandardTablePagination = ({
  currentPage,
  totalPages,
  rowsPerPage,
  onPageSizeChange,
  onPrevious,
  onNext,
}: {
  currentPage: number;
  totalPages: number;
  rowsPerPage: number;
  onPageSizeChange: (size: number) => void;
  onPrevious: () => void;
  onNext: () => void;
}) => {
  const { t } = useTranslation('common');
  return (
    <>
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <span className="text-xs font-medium text-muted-foreground">
          {t('pagination.rowsPerPage')}
        </span>
        <Select
          value={rowsPerPage.toString()}
          onValueChange={(value) => onPageSizeChange(Number(value))}
        >
          <SelectTrigger
            aria-label={t('pagination.rowsPerPage')}
            size="sm"
            className={`${TABLE_CONTROL_BUTTON_CLASSNAME} w-[68px] text-foreground`}
          >
            <SelectValue />
          </SelectTrigger>
          <StandardTableSelectContent>
            {TABLE_PAGE_SIZES.map((value) => (
              <SelectItem key={value} value={String(value)}>
                {value}
              </SelectItem>
            ))}
          </StandardTableSelectContent>
        </Select>
      </div>

      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={TABLE_CONTROL_BUTTON_CLASSNAME}
          onClick={(e) => {
            e.stopPropagation();
            onPrevious();
          }}
          disabled={currentPage <= 1}
        >
          {t('buttons.previous')}
        </Button>
        <span className="text-sm text-muted-foreground">
          {currentPage} / {Math.max(totalPages, 1)}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={TABLE_CONTROL_BUTTON_CLASSNAME}
          onClick={(e) => {
            e.stopPropagation();
            onNext();
          }}
          disabled={currentPage >= totalPages}
        >
          {t('buttons.next')}
        </Button>
      </div>
    </>
  );
};
