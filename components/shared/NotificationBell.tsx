import { X } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { Notification } from '../../types';
import { formatOvertimeHours } from '../../utils/notifications';

export interface NotificationBellProps {
  notifications: Notification[];
  unreadCount: number;
  onMarkAsRead: (id: string) => void;
  onMarkAllAsRead: () => void;
  onDelete: (id: string) => void;
  onOpenRilPreferences?: (returnFocus: HTMLButtonElement | null) => void;
}

const isRilPreferencesTip = (notification: Notification) =>
  notification.type === 'tip' && notification.data?.tipId === 'ril_preferences';

const getNotificationIconClass = (type: string) => {
  if (type === 'project_rule_triggered') return 'fa-bell';
  if (type === 'tip') return 'fa-lightbulb';
  return 'fa-folder-tree';
};

const NotificationBell: React.FC<NotificationBellProps> = ({
  notifications,
  unreadCount,
  onMarkAsRead,
  onMarkAllAsRead,
  onDelete,
  onOpenRilPreferences,
}) => {
  const { t } = useTranslation('layout');
  const [isOpen, setIsOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Store current time in state to avoid impure Date.now() calls during render
  const [currentTime, setCurrentTime] = useState(() => Date.now());

  useEffect(() => {
    if (!isOpen) return;

    const closeOutside = (event: Event) => {
      if (event.target instanceof Node && !dropdownRef.current?.contains(event.target)) {
        setIsOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setIsOpen(false);
      triggerRef.current?.focus();
    };

    const interval = setInterval(() => setCurrentTime(Date.now()), 60000);
    document.addEventListener('mousedown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      clearInterval(interval);
      document.removeEventListener('mousedown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [isOpen]);

  const handleToggleDropdown = () => {
    if (!isOpen) {
      // Update time when opening the dropdown
      setCurrentTime(Date.now());
    }
    setIsOpen(!isOpen);
  };

  const handleNotificationClick = (notification: Notification) => {
    if (!notification.isRead) {
      onMarkAsRead(notification.id);
    }
    setExpandedId(expandedId === notification.id ? null : notification.id);
  };

  const handleDelete = (e: React.MouseEvent, notificationId: string) => {
    e.stopPropagation();
    triggerRef.current?.focus();
    onDelete(notificationId);
  };

  const handleOpenRilPreferences = (notification: Notification) => {
    if (!notification.isRead) onMarkAsRead(notification.id);
    setIsOpen(false);
    onOpenRilPreferences?.(triggerRef.current);
  };

  const formatTimeAgo = useCallback(
    (timestamp: number) => {
      const diff = currentTime - timestamp;
      const minutes = Math.floor(diff / 60000);
      const hours = Math.floor(diff / 3600000);
      const days = Math.floor(diff / 86400000);

      if (minutes < 1) return t('notifications.justNow', 'Just now');
      if (minutes < 60)
        return t('notifications.minutesAgo', '{{count}} min ago', { count: minutes });
      if (hours < 24) return t('notifications.hoursAgo', '{{count}}h ago', { count: hours });
      return t('notifications.daysAgo', '{{count}}d ago', { count: days });
    },
    [currentTime, t],
  );

  const getLocalizedTitle = (notification: Notification): string => {
    if (notification.type === 'new_projects') {
      const projectCount = notification.data?.projectNames?.length || 1;
      if (projectCount === 1) {
        return t('notifications.newProject', '1 new project available');
      }
      return t('notifications.newProjects', '{{count}} new projects available', {
        count: projectCount,
      });
    }
    if (notification.type === 'project_rule_triggered') {
      return t('notifications.projectRuleTriggered', '{{rule}} triggered for {{project}}', {
        rule: notification.data?.ruleName ?? notification.title,
        project: notification.data?.projectName ?? '',
      });
    }
    if (notification.type === 'overtime_recorded') {
      const date = typeof notification.data?.date === 'string' ? notification.data.date : '';
      const hours = formatOvertimeHours(notification.data?.hours);
      if (!date || !hours) return notification.title;
      return t('notifications.overtimeRecorded', '{{hours}}h recorded on {{date}}', {
        hours,
        date,
      });
    }
    if (isRilPreferencesTip(notification)) {
      return t('notifications.rilPreferencesTipTitle');
    }
    // Fallback to the original title for unknown types
    return notification.title;
  };

  const label = t('notifications.title', 'Notifications');
  const badge = unreadCount > 99 ? '99+' : unreadCount;

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        ref={triggerRef}
        aria-expanded={isOpen}
        type="button"
        onClick={handleToggleDropdown}
        className="relative rounded-full p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        aria-label={unreadCount > 0 ? `${label} ${badge}` : label}
      >
        <i className="fa-solid fa-bell text-lg"></i>
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-[10px] font-bold text-background shadow-sm">
            {badge}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="absolute right-0 z-50 mt-3 w-[min(20rem,calc(100vw-2rem))] origin-top-right overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-xl animate-in fade-in zoom-in-95 animation-duration-200">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-border bg-popover px-4 py-3">
            <h3 className="text-sm font-semibold text-popover-foreground">{label}</h3>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  triggerRef.current?.focus();
                  onMarkAllAsRead();
                }}
                className="text-xs font-medium text-primary transition-colors hover:text-primary/80"
              >
                {t('notifications.markAllAsRead', 'Mark all as read')}
              </button>
            )}
          </div>

          {/* Notifications List */}
          <div className="max-h-96 overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-muted-foreground">
                <i className="fa-solid fa-bell-slash text-2xl mb-2 opacity-50"></i>
                <p>{t('notifications.noNotifications', 'No notifications')}</p>
              </div>
            ) : (
              notifications.map((notification) => (
                <div
                  key={notification.id}
                  className={`group w-full border-b border-border px-4 py-3 text-left transition-colors last:border-b-0 hover:bg-accent hover:text-accent-foreground ${
                    notification.isRead
                      ? 'bg-popover text-popover-foreground'
                      : 'bg-accent text-accent-foreground'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-start gap-3 text-left"
                      onClick={() => handleNotificationClick(notification)}
                    >
                      <span
                        className={`flex size-8 flex-shrink-0 items-center justify-center rounded-full ${
                          notification.isRead
                            ? 'bg-muted text-muted-foreground'
                            : 'bg-primary text-primary-foreground'
                        }`}
                      >
                        <i
                          className={`fa-solid ${getNotificationIconClass(notification.type)} text-sm`}
                        ></i>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span
                            className={`flex-1 text-sm ${
                              notification.isRead
                                ? 'text-muted-foreground'
                                : 'text-accent-foreground font-medium'
                            }`}
                          >
                            {getLocalizedTitle(notification)}
                          </span>
                          {!notification.isRead && (
                            <span className="size-2 flex-shrink-0 rounded-full bg-primary"></span>
                          )}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {formatTimeAgo(notification.createdAt)}
                          {notification.data?.clientName && (
                            <span> · {notification.data.clientName}</span>
                          )}
                          {notification.type === 'project_rule_triggered' &&
                            notification.data?.projectName && (
                              <span> · {notification.data.projectName}</span>
                            )}
                        </span>
                      </span>
                    </button>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          onClick={(e) => handleDelete(e, notification.id)}
                          className="rounded-full text-destructive opacity-0 transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
                          aria-label={t('notifications.delete', 'Delete notification')}
                        >
                          <X aria-hidden="true" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>
                        {t('notifications.delete', 'Delete notification')}
                      </TooltipContent>
                    </Tooltip>
                  </div>
                  {isRilPreferencesTip(notification) && (
                    <div className="ml-11 mt-2 space-y-2">
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {t('notifications.rilPreferencesTipMessage')}
                      </p>
                      {onOpenRilPreferences && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() => handleOpenRilPreferences(notification)}
                        >
                          <i className="fa-solid fa-arrow-right" aria-hidden="true" />
                          {t('notifications.rilPreferencesTipAction')}
                        </Button>
                      )}
                    </div>
                  )}
                  {/* Expandable project list */}
                  {notification.type === 'new_projects' &&
                    notification.data?.projectNames &&
                    notification.data.projectNames.length > 0 && (
                      <div
                        className={`ml-11 mt-2 overflow-hidden transition-[max-height,opacity] duration-200 ${
                          expandedId === notification.id ? 'max-h-40' : 'max-h-0'
                        }`}
                      >
                        <ul className="space-y-1 border-l-2 border-border pl-3 text-xs text-muted-foreground">
                          {notification.data.projectNames.map((name, idx) => (
                            <li key={`${name}-${idx}`} className="truncate">
                              {name}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                  {notification.type === 'new_projects' &&
                    notification.data?.projectNames &&
                    notification.data.projectNames.length > 0 && (
                      <button
                        type="button"
                        className="ml-11 mt-1 flex items-center gap-1 text-xs text-primary hover:text-primary/80"
                        onClick={() => {
                          setExpandedId(expandedId === notification.id ? null : notification.id);
                        }}
                      >
                        <i
                          className={`fa-solid fa-chevron-down text-[8px] transition-transform ${
                            expandedId === notification.id ? 'rotate-180' : ''
                          }`}
                        ></i>
                        {expandedId === notification.id
                          ? t('notifications.hideProjects', 'Hide projects')
                          : t('notifications.showProjects', 'Show projects')}
                      </button>
                    )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
