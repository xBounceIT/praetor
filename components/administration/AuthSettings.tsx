import { Check, Clock, Loader2, Save } from 'lucide-react';
import type React from 'react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/shared/PageHeader';
import type { PublicSsoProvider } from '../../types';
import {
  MAX_SESSION_IDLE_TIMEOUT_MINUTES,
  MIN_SESSION_IDLE_TIMEOUT_MINUTES,
} from '../../utils/sessionTimeout';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../ui/card';
import { FieldDescription, FieldError, FieldLabel, Field as UIField } from '../ui/field';
import { Input } from '../ui/input';
export interface AuthSettingsProps {
  providers: PublicSsoProvider[];
  sessionIdleTimeoutMinutes: number;
  onSetSessionIdleTimeoutMinutes: (value: number) => void | Promise<void>;
  canManageSession: boolean;
}

type AuthSettingsController = AuthSettingsProps & {
  t: ReturnType<typeof useTranslation<'auth'>>['t'];
};

const AuthSettings: React.FC<AuthSettingsProps> = (props) => {
  const { t } = useTranslation('auth');
  const controller = {
    ...props,
    t,
  };
  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <PageHeader title={t('admin.title')} subtitle={t('admin.subtitle')} />
      {props.canManageSession && <SessionPolicyPanel controller={controller} />}
      <Card>
        <CardHeader>
          <CardTitle>{t('admin.providers.title')}</CardTitle>
          <CardDescription>{t('admin.providers.description')}</CardDescription>
        </CardHeader>
        {props.providers.length > 0 && (
          <CardContent>
            <ul className="space-y-2">
              {props.providers.map(({ id, name, protocol }) => (
                <li key={id} className="flex items-center justify-between gap-4">
                  <span>{name}</span>
                  <span className="text-sm text-muted-foreground">{protocol.toUpperCase()}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        )}
      </Card>
    </div>
  );
};

const SessionPolicyPanel: React.FC<{ controller: AuthSettingsController }> = ({ controller }) => {
  const timeoutInputId = useId();
  const descriptionId = `${timeoutInputId}-description`;
  const errorId = `${timeoutInputId}-error`;
  const [draftMinutes, setDraftMinutes] = useState(String(controller.sessionIdleTimeoutMinutes));
  const [isSavingSession, setIsSavingSession] = useState(false);
  const [isSessionSaved, setIsSessionSaved] = useState(false);
  const [pendingSavedMinutes, setPendingSavedMinutes] = useState<number | null>(null);
  const [lastSessionIdleTimeoutMinutes, setLastSessionIdleTimeoutMinutes] = useState(
    controller.sessionIdleTimeoutMinutes,
  );

  if (controller.sessionIdleTimeoutMinutes !== lastSessionIdleTimeoutMinutes) {
    const didSavePendingValue = controller.sessionIdleTimeoutMinutes === pendingSavedMinutes;
    setLastSessionIdleTimeoutMinutes(controller.sessionIdleTimeoutMinutes);
    setDraftMinutes(String(controller.sessionIdleTimeoutMinutes));
    setIsSessionSaved(didSavePendingValue);
    if (pendingSavedMinutes !== null) setPendingSavedMinutes(null);
  }

  const { isValid, parsedMinutes, validationMessage, hasChanges } = validateSessionTimeout(
    draftMinutes,
    controller,
  );

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isValid) return;

    setIsSavingSession(true);
    setIsSessionSaved(false);
    setPendingSavedMinutes(parsedMinutes);
    try {
      await controller.onSetSessionIdleTimeoutMinutes(parsedMinutes);
      setIsSessionSaved(true);
    } catch {
      setPendingSavedMinutes(null);
      setIsSessionSaved(false);
    } finally {
      setIsSavingSession(false);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <Card className="gap-0 overflow-hidden rounded-lg border-border bg-background py-0">
        <CardHeader className="border-b border-border bg-muted/40 px-6 py-4 [.border-b]:pb-4">
          <CardTitle className="flex items-center gap-3 text-base">
            <Clock aria-hidden="true" className="size-4 text-praetor" />
            {controller.t('sessionPolicy.title', 'Session inactivity')}
          </CardTitle>
          <CardDescription>
            {controller.t(
              'sessionPolicy.description',
              'Choose how long a browser session can stay idle before Praetor signs the user out.',
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5 p-6">
          <UIField data-invalid={validationMessage ? true : undefined}>
            <FieldLabel htmlFor={timeoutInputId}>
              {controller.t('sessionPolicy.timeoutLabel', 'Inactivity timeout')}
            </FieldLabel>
            <div className="flex max-w-xs items-center gap-3">
              <Input
                id={timeoutInputId}
                type="number"
                min={MIN_SESSION_IDLE_TIMEOUT_MINUTES}
                max={MAX_SESSION_IDLE_TIMEOUT_MINUTES}
                step={1}
                value={draftMinutes}
                onChange={(event) => {
                  setDraftMinutes(event.target.value);
                  setPendingSavedMinutes(null);
                  setIsSessionSaved(false);
                }}
                aria-invalid={validationMessage ? true : undefined}
                aria-describedby={validationMessage ? `${descriptionId} ${errorId}` : descriptionId}
              />
              <span className="text-sm text-muted-foreground">
                {controller.t('sessionPolicy.minutesSuffix', 'minutes')}
              </span>
            </div>
            <FieldDescription id={descriptionId}>
              {controller.t('sessionPolicy.timeoutDescription', {
                min: MIN_SESSION_IDLE_TIMEOUT_MINUTES,
                max: MAX_SESSION_IDLE_TIMEOUT_MINUTES,
              })}
            </FieldDescription>
            <FieldError id={errorId}>{validationMessage}</FieldError>
          </UIField>
        </CardContent>
        <CardFooter className="flex items-center justify-between border-t border-border bg-muted/20 px-6 py-4">
          <div className="text-sm text-muted-foreground" aria-live="polite">
            {isSessionSaved ? controller.t('sessionPolicy.saved', 'Session policy saved') : null}
          </div>
          <Button type="submit" disabled={!hasChanges || isSavingSession}>
            {isSavingSession ? (
              <Loader2 data-icon="inline-start" className="animate-spin" />
            ) : isSessionSaved ? (
              <Check data-icon="inline-start" />
            ) : (
              <Save data-icon="inline-start" />
            )}
            {isSavingSession
              ? controller.t('sessionPolicy.saving', 'Saving...')
              : controller.t('sessionPolicy.save', 'Save session policy')}
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
};

export default AuthSettings;

function validateSessionTimeout(draftMinutes: string, controller: AuthSettingsController) {
  const parsedMinutes = Number(draftMinutes);
  const isValid =
    draftMinutes.trim() !== '' &&
    Number.isInteger(parsedMinutes) &&
    parsedMinutes >= MIN_SESSION_IDLE_TIMEOUT_MINUTES &&
    parsedMinutes <= MAX_SESSION_IDLE_TIMEOUT_MINUTES;
  const validationMessage =
    draftMinutes.trim() !== '' && !isValid
      ? controller.t('sessionPolicy.validation', {
          min: MIN_SESSION_IDLE_TIMEOUT_MINUTES,
          max: MAX_SESSION_IDLE_TIMEOUT_MINUTES,
        })
      : '';
  const hasChanges = isValid && parsedMinutes !== controller.sessionIdleTimeoutMinutes;
  return { isValid, parsedMinutes, validationMessage, hasChanges };
}
