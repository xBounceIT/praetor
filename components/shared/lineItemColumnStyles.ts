export const LINE_ITEM_NOTE_COLUMN_MIN_WIDTH = 244;
export const LINE_ITEM_NOTE_CELL_CLASSNAME = 'min-w-[220px]';

// Keep room for the 5rem number, slash, two gaps and the translated unit selector
// at the largest row font size, plus 12px of cell padding on each side.
export const LINE_ITEM_UNIT_COLUMN_MIN_WIDTH = 224;

const compactPadding = {
  className: 'px-1.5!',
  headerClassName: 'px-1.5!',
};

export const CUSTOMER_UNIT_COLUMN = {
  ...compactPadding,
  minWidth: LINE_ITEM_UNIT_COLUMN_MIN_WIDTH,
  autoFitMinWidth: 1,
};
export const SUPPLIER_QUOTE_COLUMN = {
  ...compactPadding,
  minWidth: 264,
  autoFitMinWidth: 210,
};
