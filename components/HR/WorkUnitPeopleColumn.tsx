import { ChevronLeft, ChevronRight, Search, UserRoundCog, UsersRound } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Pagination, PaginationContent, PaginationItem } from '@/components/ui/pagination';
import type { WorkUnit } from '@/types';
import { getInitials } from '@/utils/initials';

const PAGE_SIZE = 7;

interface WorkUnitPeopleColumnProps {
  unit: WorkUnit;
  kind: 'managers' | 'members';
  onManage?: () => void;
}

export default function WorkUnitPeopleColumn({ unit, kind, onManage }: WorkUnitPeopleColumnProps) {
  const { t } = useTranslation(['hr', 'common']);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const managers = kind === 'managers';
  const Icon = managers ? UserRoundCog : UsersRound;
  const title = t(managers ? 'hr:competenceCenters.managers' : 'hr:competenceCenters.members');
  const action = t(
    managers ? 'hr:competenceCenters.manageManagers' : 'hr:competenceCenters.manageMembers',
  );
  const searchLabel = t(
    managers ? 'hr:competenceCenters.searchManagers' : 'hr:competenceCenters.searchMembers',
  );

  const people = unit[kind];
  const total = managers ? unit.managers.length : (unit.userCount ?? people?.length ?? 0);
  const query = search.trim().toLocaleLowerCase();
  const matches = useMemo(() => {
    if (!people) return [];
    return query
      ? people.filter((person) => person.name.toLocaleLowerCase().includes(query))
      : people;
  }, [people, query]);
  const lastPage = Math.max(0, Math.ceil(matches.length / PAGE_SIZE) - 1);
  // Removing the last person on a page should keep the previous page selected.
  if (page > lastPage) setPage(lastPage);
  const start = page * PAGE_SIZE;
  const visible = matches.slice(start, start + PAGE_SIZE);

  return (
    <section
      data-slot="people-list"
      aria-label={`${title}: ${unit.name}`}
      className="min-w-0 text-sm"
    >
      <div className="space-y-3 pb-3">
        <div className="flex min-h-8 items-center gap-2">
          <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-base font-semibold">{title}</h2>
          <Badge variant="secondary" className="tabular-nums" aria-live="polite">
            {query && people?.length ? `${matches.length} / ${total}` : total}
          </Badge>
          {onManage && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="ml-auto"
              onClick={onManage}
              aria-label={`${action}: ${unit.name}`}
            >
              {action}
            </Button>
          )}
        </div>
        <InputGroup>
          <InputGroupInput
            type="search"
            placeholder={searchLabel}
            aria-label={searchLabel}
            value={search}
            disabled={!people?.length && !search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(0);
            }}
          />
          <InputGroupAddon>
            <Search aria-hidden="true" />
          </InputGroupAddon>
        </InputGroup>
      </div>
      {visible.length ? (
        <ul aria-label={title} className="divide-y border-t">
          {visible.map((person) => (
            <li key={person.id} className="flex h-11 items-center gap-3">
              <Avatar size="sm" aria-hidden="true">
                <AvatarFallback>{getInitials(person.name)}</AvatarFallback>
              </Avatar>
              <span className="truncate" title={person.name}>
                {person.name}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p
          role="status"
          className="flex min-h-24 items-center justify-center border-t text-muted-foreground"
        >
          {people?.length
            ? t('common:emptyStates.noResults')
            : total
              ? t('hr:competenceCenters.memberCount', { count: total })
              : t(
                  managers
                    ? 'hr:competenceCenters.noManagersAssigned'
                    : 'hr:competenceCenters.noMembersAssigned',
                )}
        </p>
      )}
      {lastPage > 0 && (
        <Pagination
          aria-label={`${title}: ${t('common:pagination.page')}`}
          className="border-t py-2.5"
        >
          <PaginationContent className="w-full gap-2">
            <PaginationItem
              className="mr-auto text-xs tabular-nums text-muted-foreground"
              aria-live="polite"
            >
              {t('common:pagination.showing', {
                start: start + 1,
                end: start + visible.length,
                total: matches.length,
              })}
            </PaginationItem>
            <PaginationItem>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label={`${t('common:buttons.previous')}: ${title}`}
                onClick={() => setPage(page - 1)}
                disabled={page === 0}
              >
                <ChevronLeft />
              </Button>
            </PaginationItem>
            <PaginationItem>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label={`${t('common:buttons.next')}: ${title}`}
                onClick={() => setPage(page + 1)}
                disabled={page === lastPage}
              >
                <ChevronRight />
              </Button>
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      )}
    </section>
  );
}
