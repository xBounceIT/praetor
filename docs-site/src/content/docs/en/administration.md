---
title: Administration
description: Managing users, roles, authentication, settings, email, logs, and webhooks.
sidebar:
  order: 7
---

## Users and roles

Administrators manage users, roles, and permissions. Each role should grant only the functions needed for daily work.

The **Users** page stays focused on application access: username, role, permissions, authentication method, and account status. HR data such as company phone, work email, role, department derived from competence centers, responsible user, contract, location, personal profile, and full address is managed in the **HR** module, not in Administration.

In **Administration → User Management**, open the user’s row actions and choose **Manage Assignments**. The **Assigned Tasks** dialog shows one task per row. Use the table filters to search by task, project, or client. If you have edit access, select **Associate task**, search for the task, and confirm. To remove an eligible assignment, open the three-dot menu in the row’s **Actions** column and choose **Remove assignment**. Project and client access remain available. The column appears when you can remove at least one assignment. Select **Save Assignments** to apply your changes or **Cancel** to discard them. Closing the dialog also discards unsaved changes and returns you to the user row. A new assignment includes the project and client access needed to use the task. Use **Manage client and project access** from the user’s row actions to edit or revoke that access.

**Logged hours** shows the selected user’s saved hours for each task across the available history. The summary uses actual entries linked by task ID and excludes placeholders. Open **Columns** to add **Last work date** (the latest date worked), **Time entries** (the number of included entries), **Assignment source** (the current association’s source), and **Task status** (enabled or disabled for everyone). Viewing time data requires Tracker read access for that user. A dash indicates missing or unavailable data. An actual zero-hour entry displays **0**. The CSV includes visible columns and follows the table’s filters and sort order. On narrow screens, scroll horizontally to see more columns.

Saving a project assignment also grants access to its client. Removing a project can remove that derived access. Direct client grants and task assignments are edited separately. If another editor saves changes to the same assignments first, choose **Reload assignments** and reapply your changes.

In **Roles**, choose a role at the top or click **Create**. Pick an area or search across actions. Changes stay pending when you switch pages or areas. Each Yes/No switch controls a single action. Save or cancel before switching role. A missing prerequisite stays off until you explicitly enable it. Personal notifications are always available. Admin is locked.

An action covering all records also works on unassigned records within the same resource. This is indicated beside the narrower action. Employee costs for yourself and for others are separate. A normal write grant alone cannot approve an offer, record a payment, restore a version, change assignments or import a batch.

**Access and sharing** controls saved views, table exports and tokens. A full MCP token requires both read and write grants. Access is checked on each request against the selected role and the token scope. A read-only token remains read-only even after a role change.

Suppliers have no per-user assignment boundary. The complete directory therefore requires `crm.suppliers_all.view`, while global changes and deletions require `crm.suppliers_all.update` and `crm.suppliers_all.delete`, respectively. Base supplier permissions and supplier quote, order, or invoice view permissions can load only the selector containing the identifier, name, and status; contacts, tax data, address, payment terms, and notes remain hidden.

Deleting a user requires the **Delete** permission for that employee type. Without `administration.user_management_all.view`, the caller may delete only users they manage through a shared competence center; **All** scope permits deletion of any otherwise eligible user except the caller's own account.

Viewing and changing assigned roles follows the same scope: with **User Management - Update** but without `administration.user_management_all.view`, you may act only on users managed through a shared competence center. Role changes also require `administration.user_management.assign` and an interactive browser session, reject personal API tokens, and never allow callers to change their own roles.

The `timesheets.expired_projects.create` permission allows entries dated after a project's end date. Historical entries within the project period do not require it. The built-in **Manager** and **Top Manager** roles receive it by default; grant it to other roles only when they need logging beyond the planned project period.

The view-only `projects.details.view` permission separates the jobs archive from an individual job's advanced data. Opening the detail also requires `projects.manage.view` or `projects.manage_all.view`; Manager and Top Manager receive the new permission by default, while User and Admin do not. Custom roles can be granted it explicitly.

The built-in **Top Manager** role includes every competence-center permission, including the **All** scope for view, create, update, and delete. Other roles cannot receive competence-center permissions.

When changing a role, consider the impact on every assigned user. Praetor blocks deletion of any role still assigned to a user, either as the primary role or as an additional role. After major changes, verify access with a test profile or representative user.

## Authentication

Praetor runs Better Auth on its own server. Password accounts sign in with their **sign-in email** and password. Add each account from **Administration → User Management**, select its Praetor role, and share the initial password securely. The sign-in email is independent of the contact email in **Settings → Profile**. The username remains a directory and audit label.

For local accounts, use a unique password of up to 128 characters. Empty and whitespace-only passwords and published defaults are rejected. To change your password, open **Settings → Security** and choose a different value.

In production, terminate HTTPS at your external ingress and set `BETTER_AUTH_URL` to the public HTTPS origin. To use the forwarded client IP, set `TRUST_PROXY` to the ingress peer IP addresses or CIDRs seen by Praetor.

On a trusted, isolated development network, set `NODE_ENV=development` and set `BETTER_AUTH_URL` to the exact HTTP origin of the app and API, for example `http://praetor.example.test:3000`. HTTP sends passwords and session cookies in clear text. The sample password and HTTP in tests remain restricted to loopback.

For a fresh Compose database outside loopback, run `openssl rand -base64 24` in a private terminal and set `BOOTSTRAP_ADMIN_PASSWORD` in `.env` to the result before startup. For an existing sample account, change the password on loopback first. Clear both bootstrap variables after setup. Editing them cannot reset an existing password.

### Identity providers

Set `BETTER_AUTH_SSO_PROVIDERS` to a JSON array in the Praetor app environment, then restart Praetor. Each provider needs a distinct `id`, a display `name`, a `domain`, and `protocol` set to `oidc` or `saml`. Provider endpoints require HTTPS except on loopback in development or tests. Set `BETTER_AUTH_URL` to the public origin and forward both the app and its API to the same Praetor HTTP listener from your TLS ingress.

- OIDC uses `issuer`, `authorizationEndpoint`, `tokenEndpoint`, `jwksEndpoint`, `clientId`, and `clientSecret`. Set `userInfoEndpoint` when profile claims come from UserInfo, and `tokenEndpointAuthentication` if the provider requires a particular client secret method. Register the callback `/api/auth/sso/callback/<id>` on the Praetor origin. Better Auth uses PKCE and resolves the identity by the verified issuer and subject. For a private IdP, set `trustPrivateEndpoints` to `true` for that provider and make its configured token, JWKS, and optional UserInfo URLs reachable from the Praetor backend. The setting is off by default and applies only to those exact URLs for that provider.
- SAML uses the IdP entity ID in `issuer`, its sign-in URL in `entryPoint`, its PEM signing certificate in `certificate`, and its email attribute name in `emailAttribute`. Register the SP metadata at `/api/auth/sso/saml2/sp/metadata?providerId=<id>` and the ACS at `/api/auth/sso/saml2/sp/acs/<id>`. Use SP-initiated sign-in and signed assertions with timestamp conditions.

Automatic sign-in is off by default. To send visitors without a session to a specific provider, set both variables and recreate the app container. For example, if you configured a provider with `id` equal to `entra`, use the following settings.

```dotenv
BETTER_AUTH_SSO_AUTO_REDIRECT=true
BETTER_AUTH_SSO_AUTO_REDIRECT_PROVIDER_ID=entra
```

The ID must match exactly. An empty or unknown ID, a URL, or an empty provider list leaves the manual sign-in page available. Invalid or duplicate entries in `BETTER_AUTH_SSO_PROVIDERS` still prevent startup. Set the switch to `false` to disable automatic sign-in.

Open `/#/login` to select a provider or use an existing local administrator account. After sign-out, cancellation or failure, Praetor offers manual sign-in without automatically retrying. Active sessions are preserved. Praetor keeps the requested view and any `filterId` in the same tab during sign-in. If the browser blocks tab storage, use manual sign-in. Account bindings and view permissions still apply.

The identity provider manages any multi-factor authentication required during SSO.

#### Add a user

In **Administration → User Management → Add User**, open the **Authentication method** dropdown and choose **Local** to set a password or **Single sign-on** to use a company identity. SSO requires an interactive session and `administration.user_management.sso`, `administration.user_management.create` and `administration.authentication.update`. If several providers are configured, select the user’s provider.

For either method, check one or more **Assigned Roles** and choose the **Primary Role** from the selected roles. The primary role is the default at each sign-in. To remove it, first choose a different primary role. Praetor saves the user and all roles together.

To assign multiple roles during creation, use a browser session with access to the role list and the `administration.user_management.create`, `administration.user_management.assign`, `administration.user_management.update` and `administration.user_management_all.view` permissions. A new user does not yet belong to a shared competence center. Create-only operators and personal API tokens can assign only the default `user` role. All other roles require the same permissions even when assigned individually.

For OIDC providers with first sign-in binding enabled, enter the first name, last name, verified sign-in email, exact provider username and roles. Select **Add**. The user signs in through that provider. Praetor creates no local password and keeps the roles selected by the administrator.

**Keycloak setup.** Use an organization-managed realm where users cannot choose, change or reuse another person’s username. Disable self-registration and username editing. Verify the email before provisioning and use a username distinct from the email. The signed ID token must include `preferred_username`, `email`, a boolean `email_verified` set to true and the usual stable `sub`. Check the mappers on the `profile` and `email` scopes. Add `"bindOnFirstLogin": true` to the provider object in the server’s `BETTER_AUTH_SSO_PROVIDERS` and restart Praetor. No Keycloak administrative permissions are needed.

On first sign-in, Praetor checks the provider, issuer, case-sensitive username and verified email against an active, pre-provisioned SSO account. If they match, Praetor stores the `sub` for future sign-ins. If sign-in fails, check these values and the ID token claims. Email alone never links an account. If you cannot guarantee these conditions, leave the option off and supply the `sub` when creating the user. SAML still requires the signed NameID.

### Browser sessions

Set the inactivity timeout under **Authentication**. The backend applies a changed policy on the next authenticated request. Activity in the application extends the idle window. Automatic notification checks leave it unchanged. The absolute limit defaults to eight hours and can be set with `SESSION_MAX_DURATION_MS`. Signing out revokes the user's Praetor browser sessions. An IdP can keep its own session active.

## General and email settings

General settings control cross-cutting features such as AI reporting and application preferences. Email settings are used for sending messages and notifications.

In the **AI Capabilities** tab, enable AI reporting and choose **Gemini**, **OpenRouter**, **Anthropic**, **OpenAI**, or **Local (OpenAI-compatible)**. Each provider keeps separate credentials and a model ID, so switching providers does not overwrite the previous configuration. Provider keys are encrypted at rest and are write-only: after saving, the field shows a mask and neither administrators nor API clients can retrieve the original value. Leave the mask unchanged to retain the stored key, or replace it to rotate the credential. For Anthropic, create the key in Anthropic Console and enter the exact ID of a Claude model available to the account. For OpenAI, Praetor uses the Responses API and does not require an assistant ID or a preconfigured platform conversation. Use **Check** before saving. AI reporting requests are sent by the server directly to the selected provider.

The local provider uses the OpenAI Chat Completions API and works with servers such as Ollama, vLLM, and LocalAI. Configure a base URL that includes the API prefix, for example `http://inference:11434/v1`, the exact model ID, and a Bearer token only when the server requires one. The endpoint must be reachable from the Praetor app container: `localhost` means that container, not the user's computer or the Docker host. Use the service/container DNS name or a network address reachable by the backend. Praetor accepts HTTP and HTTPS for LAN deployments, does not follow redirects, and rejects link-local or metadata destinations.

In the **Document codes** tab, administrators with general-settings update permission define the global templates used to generate codes for customer quotes, customer offers, supplier quotes, customer orders, supplier orders, customer invoices, and supplier invoices. Each module has a prefix, a template, and the number of sequence digits (1 to 9, default 4). Available placeholders are `{PREFIX}`, `{YY}`, `{YYYY}`, and `{SEQ}`; `{SEQ}` and a year placeholder (`{YY}` or `{YYYY}`) are required. Literal template text can contain only letters, numbers, underscores, and hyphens, so generated codes remain usable in document URLs. Praetor shows a live preview and rejects blank templates, unknown placeholders, invalid prefixes, or rendered codes longer than the 100-character document-code limit.

In the same tab, **Revision codes** configures the prefix, template, and padding used for sent quote and offer snapshots. The default is prefix `REV`, template `{PREFIX}{SEQ}`, and padding `1`, so the first revision is `REV1`. `{SEQ}` is required and the counter is separate for every individual document rather than per module or year. Changes apply only to future revisions: existing revision codes remain immutable, and assigned numbers stay reserved after a restore.

Counters are separate per module and year and restart from `0001` at the beginning of each year: a new year's sequence is independent from the previous year. Invoices use the **Issue Date** year, while quotes, offers, and orders use the server's current date. Changing a template affects only documents created in the future: existing codes are not renamed.

When a document is created from a source document, Praetor reuses the source code's year and sequence in the target module: a quote `PREV_26_0045` can generate an offer `OFF_26_0045` even if `OFF_26_0044` does not exist. These gaps are expected. The same rule applies to source codes or manual overrides that match the `prefix_year_sequence_...` shape with `_` as separator; a parseable manual override reserves its own module counter at least to the following value. If the inherited target code is already taken, Praetor reports a collision instead of advancing automatically to another sequence. For customer invoices, if an invoice is already linked to the same order, later invoices use the module's sequential counter instead.

In **Branding**, administrators customize the company name and logo. The sidebar always keeps the "PRAETOR" product wordmark and shows the company name in the secondary line under it, replacing the role/workspace label; that same name automatically identifies the client for Internal jobs and stays synchronized when Branding changes. The bottom version label remains "Praetor v...". The uploaded logo replaces both the sidebar icon and the login-screen logo. Logos accept PNG, JPEG, WEBP, or SVG up to 2 MB; leaving a field empty restores the bundled Praetor default. Branding is readable publicly so the login screen can show it before sign-in, but only administrators with the general-settings update permission can change it.

In **Tracking Preferences**, administrators also configure the metadata used by the RIL statement: company name, default start and exit times, lunch-break minutes, Notes options, and Location options. Notes are configured with separate **Code** and **Name** fields; Location options are configured with addable name rows, with the first option used for office days and the second for remote days. The default times populate valid RIL workdays, and the lunch-break value is used to recalculate RIL Hours and PICAP from editable entrance and exit times; none of these settings change existing time entries.

RIL page visibility is managed through the **timesheets.ril.view** role permission. First startup grants this permission to the built-in `user`, `manager` and `top_manager` roles.

After changing SMTP, sender, or security options, always run a send test before considering the configuration complete.

## Logs

The **Audit** tab helps reconstruct access and relevant operations. Filter by period to reduce noise and focus on the event you need to analyze.

The **SIEM** tab configures streaming for runtime logs and application audits to a syslog collector. Events use UTF-8 LEEF 2.0 with an RFC 5424 header and `^` delimiter. UDP, TCP, and TLS are supported; TCP/TLS can use newline or octet-counting framing. TLS always verifies the server certificate (minimum TLS 1.2); a private CA and client credentials can be supplied for mTLS. The client private key is encrypted and uses the Keep/Replace workflow in the UI. The CA, client certificate, and private key can be imported from PEM files up to 64 KB.

Configuration follows **Save → Test → Enable**. Changing the destination, framing, syslog identity, or TLS material automatically disables streaming and requires a new test. For UDP, a test only confirms that the operating system accepted the datagram; for TCP/TLS it confirms connection and write, not application-level ingestion by the SIEM.

The PostgreSQL queue preserves events across failures and restarts and retries with increasing delays. Disabling streaming keeps the backlog. Retention and capacity are configurable; when either limit is exceeded, Praetor drops the oldest events first and displays counters in the SIEM tab. The backlog always follows the current destination configuration. Updating configuration requires `administration.logs.update`; users with only `view` can inspect the tab in read-only mode.

## Webhooks

Webhooks let administrators register public outbound HTTPS targets that Praetor can call to notify external systems. The **Webhooks** page lists every configured target and is available to administrators with the matching `administration.webhooks` permissions.

Each target defines:

- **Name** and an optional **Description** to identify the integration.
- **URL** — the public HTTPS endpoint Praetor calls. URLs with embedded credentials and loopback, private, link-local, or reserved destinations are rejected. Praetor resolves and pins the address before connecting and does not follow redirects.
- **HTTP method** — `GET`, `POST` (default), `PUT`, `PATCH`, or `DELETE`.
- **Authentication** — how Praetor authenticates to the target: **None**, **Bearer token**, **Basic** (username and password), or **API key** (a value sent under a custom header you name). The secret credential is encrypted at rest and never returned to the browser; when editing it shows a **Stored — Replace** badge, and the same Keep / Replace behavior as the other secret fields preserves it unless you explicitly replace or clear it.
- **Custom headers** — optional key/value pairs attached to every request, layered on top of the authentication header. Every value is encrypted at rest and masked in the API and browser. Editing uses **Stored — Replace** controls; leave a stored value untouched to preserve it, or choose **Replace** to set or clear it.
- **Enabled** — a toggle that marks the target active or inactive.

Create, edit, and delete actions are gated by the create, update, and delete permissions respectively, and every change is written to the audit log.

This page configures targets only; the events that trigger each webhook are wired up separately, for example in job-rule actions.

> Upgrade note: `http://` targets saved by earlier versions are no longer dispatched. Update them to a public HTTPS endpoint before re-enabling rules that use them.
>
> When upgrading from a version that stored custom header values in plaintext, stop all older API instances and take a database backup before starting the new version. Startup encrypts existing values in place; an older image cannot dispatch those encrypted headers. Roll back by restoring the pre-upgrade backup before restarting the older image.
