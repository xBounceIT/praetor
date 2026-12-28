import {
  Bell,
  BookOpen,
  KeyRound,
  LockKeyhole,
  type LucideIcon,
  Pen,
  Search,
  Settings,
  Trash2,
} from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/shared/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ApiError } from '@/services/api/client';
import {
  actionIds,
  actionArea,
  actionResource,
  type ActionId,
  definitionFor,
  missingRequirements,
  scopeOf,
} from '../../server/utils/actionCatalog';
import type { Role } from '../../types';
import {
  hasPermission,
  isTopManagerOnlyPermission,
  TOP_MANAGER_ROLE_ID,
} from '../../utils/permissions';
import { TABLE_PAGE_SIZES } from '../../utils/tablePageSize';
import { toastError } from '../../utils/toast';
import { moduleIcons } from '../moduleIcons';
import DeleteConfirmModal from '../shared/DeleteConfirmModal';
import HeaderAddButton from '../shared/HeaderAddButton';
import Modal from '../shared/Modal';
import {
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalDescription,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from '../shared/ModalLayout';
import { StandardTablePagination } from '../shared/StandardTable';

export interface RolesViewProps {
  roles: Role[];
  permissions: string[];
  onCreateRole: (name: string, permissions: string[]) => Promise<string | void>;
  onRenameRole: (id: string, name: string) => Promise<void>;
  onUpdateRolePermissions: (id: string, permissions: string[]) => Promise<void>;
  onDeleteRole: (id: string) => Promise<void>;
}

const icons: Record<string, LucideIcon> = {
  ...moduleIcons,
  access: KeyRound,
  settings: Settings,
  docs: BookOpen,
  notifications: Bell,
};
const hints: Record<string, string> = {
  'projects.economics.view': 'economicInfo',
  'projects.economics.edit': 'editInfo',
  'projects.details.view': 'detailsInfo',
  'projects.assignments.view': 'assignmentInfo',
};
// Keep stored IDs when editing an existing role without advertising obsolete grants as controls.
const retained = new Set<string>([
  'timesheets.recurring.update',
  'crm.suppliers.update',
  'crm.suppliers.delete',
]);
const isFixed = (id: string) =>
  retained.has(id) ||
  id === 'settings.view' ||
  id.startsWith('notifications.') ||
  id.startsWith('administration.');

function ActionTable({
  role,
  grants,
  disabled,
  onChange,
}: {
  role: Role;
  grants: string[];
  disabled: boolean;
  onChange: (id: string) => void;
}) {
  const { t, i18n } = useTranslation(['administration', 'layout', 'common']);
  const prefix = useId();
  const [query, setQuery] = useState('');
  const [area, setArea] = useState('projects');
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState<number>(TABLE_PAGE_SIZES[0]);
  const changeArea = (key: string) => {
    setArea(key);
    setPage(1);
  };
  const areaName = (key: string) =>
    key === 'access'
      ? t('administration:roles.access')
      : t(`layout:modules.${key}`, { defaultValue: key });
  const resourceName = (id: string) => t(`administration:permissions.${actionResource(id)}`);
  const label = (id: string) => t(`administration:roles.actions.${id.replaceAll('.', '_')}`);
  const search = query.trim().toLocaleLowerCase(i18n.language);
  const visible = actionIds.filter(
    (id) =>
      (!retained.has(id) || grants.includes(id)) &&
      (role.isAdmin || !id.startsWith('administration.')) &&
      (role.id === TOP_MANAGER_ROLE_ID || !isTopManagerOnlyPermission(id)) &&
      (!search ||
        [id, resourceName(id), label(id), areaName(actionArea(id))].some((text) =>
          text.toLocaleLowerCase(i18n.language).includes(search),
        )),
  );
  const areas = Object.keys(icons).filter((key) => visible.some((id) => actionArea(id) === key));
  const current = areas.includes(area) ? area : areas[0];
  const selected = (id: string) => id === 'settings.view' || grants.includes(id);
  const rows = visible.filter((id) => actionArea(id) === current);
  const totalPages = Math.ceil(rows.length / rowsPerPage);
  const currentPage = Math.min(page, Math.max(1, totalPages));
  const start = (currentPage - 1) * rowsPerPage;
  const hint = (id: ActionId) => {
    const resource = actionResource(id);
    if (retained.has(id)) return 'retained';
    if (id === 'settings.view') return 'personal';
    if (id === 'projects.assignments.projects' || id === 'projects.assignments.tasks')
      return 'membership';
    if (id === 'crm.clients_all.view') return 'customerList';
    if (resource === 'hr.costs_all') return 'scopeOther';
    if (resource.endsWith('_all')) return 'scopeAll';
    if (resource === 'access.mcp') return 'mcpInfo';
    if (resource === 'reports.time_report') return 'scopeReport';
    return hints[id];
  };
  return (
    <div className="flex flex-col overflow-hidden rounded-xl border bg-card text-card-foreground md:h-[clamp(28rem,calc(100dvh-17rem),42rem)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="text-base font-semibold">{t('administration:roles.permissions')}</h2>
          <Badge variant="secondary">
            {t('administration:roles.permissionCount', {
              count: actionIds.filter(selected).length,
            })}
          </Badge>
          {(role.isAdmin || role.isSystem) && (
            <Badge variant="outline">{t('administration:roles.badges.system')}</Badge>
          )}
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            className="pl-9"
            aria-label={t('administration:roles.search')}
            placeholder={t('administration:roles.search')}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </div>
      {current ? (
        <Tabs
          orientation="vertical"
          className="min-h-0 flex-1 flex-col gap-0 md:flex-row"
          value={current}
          onValueChange={changeArea}
        >
          <div className="border-b bg-muted/30 p-2 md:w-60 md:shrink-0 md:overflow-y-auto md:border-r md:border-b-0">
            <TabsList
              aria-label={t('administration:roles.area')}
              className="hidden w-full bg-transparent md:flex"
            >
              {areas.map((key) => {
                const Icon = icons[key];
                const items = visible.filter((id) => actionArea(id) === key);
                return (
                  <TabsTrigger
                    className="h-auto min-h-10 gap-2 px-3 py-2 text-left whitespace-normal"
                    value={key}
                    key={key}
                  >
                    <Icon />
                    <span className="flex-1">{areaName(key)}</span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {items.filter(selected).length}/{items.length}
                    </span>
                  </TabsTrigger>
                );
              })}
            </TabsList>
            <div className="md:hidden">
              <Select value={current} onValueChange={changeArea}>
                <SelectTrigger className="w-full" aria-label={t('administration:roles.area')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {areas.map((key) => (
                    <SelectItem value={key} key={key}>
                      {areaName(key)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <TabsContent key={current} value={current} className="flex min-h-0 min-w-0 flex-col">
            <div key={`${search}:${rowsPerPage}:${currentPage}`} className="flex-1 overflow-y-auto">
              <Table className="table-fixed">
                <TableHeader>
                  <TableRow className="bg-muted/30">
                    <TableHead className="px-4">{t('administration:roles.action')}</TableHead>
                    <TableHead className="w-24 text-right sm:w-32 sm:px-5">
                      {t('administration:roles.allowed')}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.slice(start, start + rowsPerPage).map((id) => {
                    const checked = selected(id);
                    const locked = disabled || isFixed(id);
                    const missing = missingRequirements(id, grants);
                    const description = hint(id);
                    const requirements = definitionFor(id).requires;
                    const inherited =
                      id !== 'crm.clients.view' &&
                      !id.startsWith('hr.costs.') &&
                      selected(scopeOf(id));
                    const descriptionId =
                      description || requirements?.length || inherited
                        ? `${prefix}-${id}`
                        : undefined;
                    return (
                      <TableRow key={id}>
                        <TableCell className="space-y-1 px-4 py-3 whitespace-normal">
                          <div className="text-xs font-medium text-muted-foreground">
                            {resourceName(id)}
                          </div>
                          <div className="font-medium">{label(id)}</div>
                          {descriptionId && (
                            <div id={descriptionId} className="space-y-1">
                              {description && (
                                <p className="text-xs text-muted-foreground">
                                  {t(`administration:roles.${description}`)}
                                </p>
                              )}
                              {requirements?.map((group) => (
                                <p
                                  key={group.join()}
                                  className={
                                    checked && missing.includes(group)
                                      ? 'text-xs font-medium text-destructive'
                                      : 'text-xs text-muted-foreground'
                                  }
                                >
                                  {t('administration:roles.needs', {
                                    name: group.map(label).join(t('administration:roles.or')),
                                  })}
                                </p>
                              ))}
                              {inherited && (
                                <p className="text-xs text-muted-foreground">
                                  {t('administration:roles.inherited')}
                                </p>
                              )}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="sm:px-5">
                          <div className="flex items-center justify-end gap-2">
                            {locked && (
                              <LockKeyhole className="hidden size-3.5 text-muted-foreground sm:block" />
                            )}
                            <span className="text-xs text-muted-foreground">
                              {t(checked ? 'administration:roles.yes' : 'administration:roles.no')}
                            </span>
                            <Switch
                              aria-label={`${resourceName(id)} ${label(id)}`}
                              aria-describedby={descriptionId}
                              data-action={id}
                              disabled={locked}
                              checked={checked}
                              onCheckedChange={() => onChange(id)}
                            />
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
              <StandardTablePagination
                currentPage={currentPage}
                totalPages={totalPages}
                rowsPerPage={rowsPerPage}
                onPageSizeChange={(size) => {
                  setRowsPerPage(size);
                  setPage(1);
                }}
                onPrevious={() => setPage(currentPage - 1)}
                onNext={() => setPage(currentPage + 1)}
              />
            </div>
          </TabsContent>
        </Tabs>
      ) : (
        <p className="p-8 text-center text-sm text-muted-foreground">
          {t('administration:roles.empty')}
        </p>
      )}
    </div>
  );
}

export default function RolesView({
  roles,
  permissions,
  onCreateRole,
  onRenameRole,
  onDeleteRole,
  onUpdateRolePermissions,
}: RolesViewProps) {
  const { t } = useTranslation(['administration', 'common']);
  const [selected, setSelected] = useState('');
  const [name, setName] = useState('');
  const [dialog, setDialog] = useState<'create' | 'rename' | 'delete' | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<{ roleId: string; grants: string[] } | null>(null);
  const sorted = roles.toSorted((a, b) => a.name.localeCompare(b.name));
  const role =
    roles.find((r) => r.id === selected) || roles.find((r) => r.id === 'user') || sorted[0];
  const grants = (draft && draft.roleId === role?.id ? draft.grants : role?.permissions) ?? [];
  const changes = actionIds.filter(
    (id) => grants.includes(id) !== role?.permissions.includes(id),
  ).length;
  const canGrant = hasPermission(permissions, 'administration.roles.grant');
  const canEdit =
    canGrant && hasPermission(permissions, 'administration.roles.update') && !role?.isAdmin;
  const custom = role && !role.isSystem && !role.isAdmin;
  const run = async (task: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await task();
      setDialog(null);
      setDraft(null);
    } catch (error) {
      toastError(
        error instanceof ApiError && error.errorCode === 'role_name_taken'
          ? t('administration:roles.nameTaken')
          : t('common:messages.errorOccurred'),
      );
    } finally {
      setBusy(false);
    }
  };
  const create = dialog === 'create';
  return (
    <div className="min-w-0 space-y-4">
      <PageHeader title={t('administration:roles.title')} />
      <div className="flex items-center justify-between gap-3">
        <Select
          disabled={busy || changes > 0 || !role}
          value={role?.id ?? ''}
          onValueChange={(id) => {
            setDraft(null);
            setSelected(id);
          }}
        >
          <SelectTrigger
            className="h-10 min-w-0 flex-1 sm:max-w-xs"
            aria-label={t('administration:roles.select')}
          >
            <SelectValue placeholder={t('administration:roles.select')} />
          </SelectTrigger>
          <SelectContent>
            {sorted.map((r) => (
              <SelectItem key={r.id} value={r.id}>
                {r.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {canGrant && hasPermission(permissions, 'administration.roles.create') && (
          <HeaderAddButton
            disabled={busy || changes > 0}
            onClick={() => {
              setName('');
              setDialog('create');
            }}
          >
            {t('common:buttons.create')}
          </HeaderAddButton>
        )}
      </div>
      {role && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 flex-[1_1_18rem] text-sm text-muted-foreground">
              {role.isAdmin
                ? t('administration:roles.fixed')
                : changes
                  ? t('administration:roles.pending')
                  : t('administration:roles.implicit')}
            </p>
            {custom && !changes && (
              <div className="flex gap-2">
                {hasPermission(permissions, 'administration.roles.update') && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setName(role.name);
                      setDialog('rename');
                    }}
                  >
                    <Pen />
                    {t('administration:roles.renameRole')}
                  </Button>
                )}
                {hasPermission(permissions, 'administration.roles.delete') && (
                  <Button size="sm" variant="outline" onClick={() => setDialog('delete')}>
                    <Trash2 />
                    {t('administration:roles.deleteRole')}
                  </Button>
                )}
              </div>
            )}
          </div>
          {!!changes && canEdit && (
            <div className="sticky top-0 z-10 flex flex-wrap items-center justify-end gap-2 rounded-lg border bg-background p-2 shadow-sm">
              <span className="mr-auto text-sm">
                {t('administration:roles.changes', { count: changes })}
              </span>
              <Button disabled={busy} variant="ghost" onClick={() => setDraft(null)}>
                {t('common:buttons.cancel')}
              </Button>
              <Button
                disabled={busy}
                onClick={() => run(() => onUpdateRolePermissions(role.id, grants))}
              >
                {t('common:buttons.save')}
              </Button>
            </div>
          )}
          <ActionTable
            key={role.id}
            role={role}
            grants={grants}
            disabled={busy || !canEdit}
            onChange={(id) =>
              setDraft({
                roleId: role.id,
                grants: grants.includes(id) ? grants.filter((p) => p !== id) : [...grants, id],
              })
            }
          />
        </>
      )}
      <Modal
        isOpen={create || dialog === 'rename'}
        onClose={() => setDialog(null)}
        ariaLabel={null}
      >
        {() => (
          <ModalContent size="lg">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!name.trim()) return;
                void run(async () => {
                  if (create) {
                    const createdId = await onCreateRole(name.trim(), [
                      'settings.view',
                      'settings.update',
                      'docs.api.view',
                      'docs.frontend.view',
                    ]);
                    if (createdId) setSelected(createdId);
                  } else if (role) await onRenameRole(role.id, name.trim());
                });
              }}
            >
              <ModalHeader>
                <div>
                  <ModalTitle>
                    {t(
                      create
                        ? 'administration:roles.createRole'
                        : 'administration:roles.renameRole',
                    )}
                  </ModalTitle>
                  <ModalDescription>
                    {t(
                      create
                        ? 'administration:roles.new'
                        : 'administration:roles.renameRoleSubtitle',
                    )}
                  </ModalDescription>
                </div>
                <ModalCloseButton onClick={() => setDialog(null)} />
              </ModalHeader>
              <ModalBody>
                <Field>
                  <FieldLabel htmlFor="role-name" required>
                    {t('common:labels.name')}
                  </FieldLabel>
                  <Input
                    id="role-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    maxLength={100}
                  />
                </Field>
              </ModalBody>
              <ModalFooter>
                <Button type="button" variant="ghost" onClick={() => setDialog(null)}>
                  {t('common:buttons.cancel')}
                </Button>
                <Button disabled={busy || !name.trim()} type="submit">
                  {t(create ? 'common:buttons.create' : 'common:buttons.save')}
                </Button>
              </ModalFooter>
            </form>
          </ModalContent>
        )}
      </Modal>
      <DeleteConfirmModal
        isOpen={dialog === 'delete' && !!custom}
        onClose={() => setDialog(null)}
        onConfirm={() => run(() => onDeleteRole(role.id))}
        isDeleting={busy}
        title={t('administration:roles.deleteRole')}
        description={t('common:messages.deleteConfirmNamed', { name: role?.name })}
      />
    </div>
  );
}
