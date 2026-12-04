import { Check, Clock, Loader2, Save, ShieldCheck } from 'lucide-react';
import type React from 'react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MfaExemptionUser, PublicSsoProvider, Role } from '../../types';
import {
  MAX_SESSION_IDLE_TIMEOUT_MINUTES,
  MIN_SESSION_IDLE_TIMEOUT_MINUTES,
} from '../../utils/sessionTimeout';
import SelectControl from '../shared/SelectControl';
import { Button } from '../ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '../ui/card';
import { FieldDescription, FieldError, FieldLabel, Field as UIField } from '../ui/field';
import { Input } from '../ui/input';
import { Switch } from '../ui/switch';

type RoleOption = { id: string; name: string };

export interface AuthSettingsProps {
  roles: Role[];
  users: MfaExemptionUser[];
  providers: PublicSsoProvider[];
  // 2FA org policy (all persisted through the general-settings endpoint). `enableTotp` is the global
  // feature switch; `enforceTotp` the master enforcement switch; the role/user-id lists scope enforcement.
  enableTotp: boolean;
  onSetEnableTotp: (value: boolean) => void | Promise<void>;
  enforceTotp: boolean;
  onSetEnforceTotp: (value: boolean) => void | Promise<void>;
  enforcedRoleIds: string[];
  onSetEnforcedRoleIds: (value: string[]) => void | Promise<void>;
  exemptRoleIds: string[];
  exemptUserIds: string[];
  onSetExemptRoleIds: (value: string[]) => void | Promise<void>;
  onSetExemptUserIds: (value: string[]) => void | Promise<void>;
  // The 2FA policy persists through the general-settings endpoint (administration.general.update).
  // The controls live on this auth page for discoverability, so we hide the MFA tab from users who
  // can view auth settings but lack general.update — otherwise they would see controls that 403 on
  // save. Visible iff usable.
  sessionIdleTimeoutMinutes: number;
  onSetSessionIdleTimeoutMinutes: (value: number) => void | Promise<void>;
  canManageSession: boolean;
  canManageMfa: boolean;
}

type AuthSettingsController = AuthSettingsProps & {
  t: ReturnType<typeof useTranslation<'auth'>>['t'];
  roleOptions: RoleOption[];
  userOptions: RoleOption[];
};

const AuthSettings: React.FC<AuthSettingsProps> = (props) => {
  const { t } = useTranslation('auth');
  const controller = {
    ...props,
    t,
    roleOptions: props.roles.map(({ id, name }) => ({ id, name })),
    userOptions: props.users.map(({ id, name, username }) => ({
      id,
      name: `${name} (${username})`,
    })),
  };
  return (
    <div className="mx-auto max-w-5xl space-y-8">
      {props.canManageMfa && <MfaPolicyPanel controller={controller} />}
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

const MfaPolicyPanel: React.FC<{ controller: AuthSettingsController }> = ({ controller }) => (
  <div className="space-y-8">
    <Card className="gap-0 overflow-hidden rounded-lg border-border bg-background py-0">
      <CardHeader className="border-b border-border bg-muted/40 px-6 py-4 [.border-b]:pb-4">
        <CardTitle className="flex items-center gap-3 text-base">
          <ShieldCheck aria-hidden="true" className="size-4 text-praetor" />
          {controller.t('mfa.enable.label', 'Enable two-factor authentication')}
        </CardTitle>
        <CardDescription>
          {controller.t(
            'mfa.enable.description',
            'Allow authenticator enrollment for password accounts. Enrolled accounts still use their second factor when enrollment is off.',
          )}
        </CardDescription>
        <CardAction>
          <Switch
            id="enable-totp"
            checked={controller.enableTotp}
            onCheckedChange={controller.onSetEnableTotp}
            aria-label={controller.t('mfa.enable.label', 'Enable two-factor authentication')}
          />
        </CardAction>
      </CardHeader>
      <CardContent className="p-6">
        <p className="text-xs text-muted-foreground">
          {controller.t(
            'mfa.ssoNote',
            'Users signing in through SSO (OIDC or SAML) are governed by their identity provider and are never subject to Praetor 2FA.',
          )}
        </p>
      </CardContent>
    </Card>
    <MfaEnforcementCard controller={controller} />
  </div>
);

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

const MfaEnforcementCard: React.FC<{ controller: AuthSettingsController }> = ({ controller }) => (
  <Card className="gap-0 overflow-hidden rounded-lg border-border bg-background py-0">
    <CardHeader className="border-b border-border bg-muted/40 px-6 py-4 [.border-b]:pb-4">
      <CardTitle className="flex items-center gap-3 text-base">
        <ShieldCheck aria-hidden="true" className="size-4 text-praetor" />
        {controller.t('mfa.enforce.label', 'Enforce two-factor authentication')}
      </CardTitle>
      <CardDescription>
        {controller.t(
          'mfa.enforce.description',
          'Require enrolled 2FA for the selected roles. Affected users without 2FA are guided through setup at their next sign-in.',
        )}
      </CardDescription>
      <CardAction>
        <Switch
          id="enforce-totp"
          checked={controller.enforceTotp}
          disabled={!controller.enableTotp}
          onCheckedChange={controller.onSetEnforceTotp}
          aria-label={controller.t('mfa.enforce.label', 'Enforce two-factor authentication')}
        />
      </CardAction>
    </CardHeader>
    <CardContent className="space-y-6 p-6">
      <MfaRoleSelect
        controller={controller}
        id="totp-enforced-roles"
        label={controller.t('mfa.enforcedRoles.label', 'Enforce 2FA for these roles')}
        description={controller.t(
          'mfa.enforcedRoles.description',
          'Users holding any selected role must use 2FA. Leave empty to require it for everyone (password accounts).',
        )}
        options={controller.roleOptions}
        value={controller.enforcedRoleIds}
        placeholder={controller.t('mfa.enforcedRoles.placeholder', 'Everyone (password accounts)')}
        onChange={controller.onSetEnforcedRoleIds}
      />
      <MfaRoleSelect
        controller={controller}
        id="totp-exempt-roles"
        label={controller.t('mfa.exemptRoles.label', 'Exempt these roles from 2FA')}
        description={controller.t(
          'mfa.exemptRoles.description',
          'Users holding any selected role are never required to use 2FA, even if another of their roles is enforced.',
        )}
        options={controller.roleOptions}
        value={controller.exemptRoleIds}
        placeholder={controller.t('mfa.exemptRoles.placeholder', 'No exemptions')}
        onChange={controller.onSetExemptRoleIds}
      />
      <MfaRoleSelect
        controller={controller}
        id="totp-exempt-users"
        label={controller.t('mfa.exemptUsers.label', 'Exempt these users from 2FA')}
        description={controller.t(
          'mfa.exemptUsers.description',
          'Selected users are never required to use 2FA, even if their roles are enforced.',
        )}
        options={controller.userOptions}
        value={controller.exemptUserIds}
        placeholder={controller.t('mfa.exemptUsers.placeholder', 'No user exemptions')}
        onChange={controller.onSetExemptUserIds}
      />
    </CardContent>
  </Card>
);

const MfaRoleSelect: React.FC<{
  controller: AuthSettingsController;
  id: string;
  label: string;
  description: string;
  options: RoleOption[];
  value: string[];
  placeholder: string;
  onChange: (value: string[]) => void | Promise<void>;
}> = ({ controller, id, label, description, options, value, placeholder, onChange }) => (
  <UIField>
    <FieldLabel htmlFor={id}>{label}</FieldLabel>
    <FieldDescription>{description}</FieldDescription>
    <SelectControl
      id={id}
      isMulti
      searchable
      disabled={!controller.enableTotp || !controller.enforceTotp}
      options={options}
      value={value}
      onChange={(nextValue) => onChange(Array.isArray(nextValue) ? nextValue : [nextValue])}
      placeholder={placeholder}
    />
  </UIField>
);

export default AuthSettings;
