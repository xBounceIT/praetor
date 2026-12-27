import type { Translate } from '@/i18n';
import { TableActionTooltip } from '../shared/TableActionTooltip';
import { TABLE_ROW_ACTION_BUTTON_CLASSNAME } from '../shared/tableControlStyles';
export const renderInvoiceActions = (t: Translate, onEdit: () => void, onDelete?: () => void) => (
  <div className="flex justify-end gap-2">
    <TableActionTooltip label={t('common:buttons.edit')}>
      {() => (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onEdit();
          }}
          aria-label={t('common:buttons.edit')}
          className={TABLE_ROW_ACTION_BUTTON_CLASSNAME}
        >
          <i className="fa-solid fa-pen-to-square"></i>
        </button>
      )}
    </TableActionTooltip>
    {onDelete && (
      <TableActionTooltip label={t('common:buttons.delete')}>
        {() => (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onDelete();
            }}
            aria-label={t('common:buttons.delete')}
            className="rounded-lg p-2 text-red-600 transition-colors hover:bg-red-50 hover:text-red-600"
          >
            <i className="fa-solid fa-trash-can"></i>
          </button>
        )}
      </TableActionTooltip>
    )}
  </div>
);
