---
title: Administration
description: Managing users, roles, authentication, settings, email, logs, and webhooks.
sidebar:
  order: 7
---

## Users and roles

Administrators manage users, roles, and permissions. Each role should grant only the functions needed for daily work.

The **Users** page stays focused on application access: username, role, permissions, authentication method, and account status. HR data such as company phone, work email, role, department derived from competence centers, responsible user, contract, location, personal profile, and full address is managed in the **HR** module, not in Administration.

Permission rows marked **All** grant cross-record access for the same area, such as all clients, suppliers, projects, tasks, time entries, or competence centers. **View** opens the matching view and allows reading every matching record; when selected, **Create**, **Update**, and **Delete** are real write permissions and can operate on records that are not assigned to the user. Non-**All** permissions keep the user's assigned-record scope.

Suppliers have no per-user assignment boundary. The complete directory therefore requires `crm.suppliers_all.view`, while global changes and deletions require `crm.suppliers_all.update` and `crm.suppliers_all.delete`, respectively. Base supplier permissions and supplier quote, order, or invoice view permissions can load only the selector containing the identifier, name, and status; contacts, tax data, address, payment terms, and notes remain hidden.

Deleting a user requires the **Delete** permission for that employee type. Without `administration.user_management_all.view`, the caller may delete only users they manage through a shared competence center; **All** scope permits deletion of any otherwise eligible user except the caller's own account.

Viewing and changing assigned roles follows the same scope: with **User Management - Update** but without `administration.user_management_all.view`, you may act only on users managed through a shared competence center. Role changes also require an interactive browser session, reject personal API tokens, and never allow callers to change their own roles.

The `timesheets.expired_projects.create` permission allows entries dated after a project's end date. Historical entries within the project period do not require it. The built-in **Manager** and **Top Manager** roles receive it by default; grant it to other roles only when they need logging beyond the planned project period.

The view-only `projects.details.view` permission separates the jobs archive from an individual job's advanced data. Opening the detail also requires `projects.manage.view` or `projects.manage_all.view`; Manager and Top Manager receive the new permission by default, while User and Admin do not. Custom roles can be granted it explicitly.

The built-in **Top Manager** role includes every competence-center permission, including the **All** scope for view, create, update, and delete. Other roles cannot receive competence-center permissions.

When changing a role, consider the impact on every assigned user. Praetor blocks deletion of any role still assigned to a user, either as the primary role or as an additional role. After major changes, verify access with a test profile or representative user.

## Authentication

Praetor runs Better Auth on its own server. Password accounts sign in with their **sign-in email** and password. Add each account from **Administration → User Management**, select its Praetor role, and share the initial password securely. The sign-in email is independent of the contact email in **Settings → Profile**. The username remains a directory and audit label.

### Identity providers

Set `BETTER_AUTH_SSO_PROVIDERS` to a JSON array in the backend environment, then restart Praetor. Each provider needs a distinct `id`, a display `name`, a `domain`, and `protocol` set to `oidc` or `saml`. Use HTTPS for the application origin and provider endpoints outside isolated loopback development. Set `BETTER_AUTH_URL` to the public origin that serves both the app and its API.

- OIDC uses `issuer`, `authorizationEndpoint`, `tokenEndpoint`, `jwksEndpoint`, `clientId`, and `clientSecret`. Set `userInfoEndpoint` when profile claims come from UserInfo, and `tokenEndpointAuthentication` if the provider requires a particular client secret method. Register the callback `/api/auth/sso/callback/<id>` on the Praetor origin. Better Auth uses PKCE and resolves the identity by the verified issuer and subject.
- SAML uses the IdP entity ID in `issuer`, its sign-in URL in `entryPoint`, its PEM signing certificate in `certificate`, and its email attribute name in `emailAttribute`. Register the SP metadata at `/api/auth/sso/saml2/sp/metadata?providerId=<id>` and the ACS at `/api/auth/sso/saml2/sp/acs/<id>`. Use SP-initiated sign-in and signed assertions with timestamp conditions.

To provision an SSO user, choose the configured provider and enter the IdP subject (OIDC `sub` or SAML NameID) when creating the app user. The binding requires user-creation permission and **Authentication → Update**. The email you enter identifies the Praetor account. Role assignments come from Praetor. A directory can connect through your configured IdP.

### Browser sessions

Set the inactivity timeout under **Authentication**. The backend applies a changed policy on the next authenticated request. Activity in the application extends the idle window. Automatic notification checks leave it unchanged. The absolute limit defaults to eight hours and can be set with `SESSION_MAX_DURATION_MS`. Signing out revokes the user's Praetor browser sessions. An IdP can keep its own session active.

### Two-factor authentication

Password users set up an authenticator app from **Settings → Security**. Confirm the current password, scan the QR code or enter the setup key, and enter a six-digit code. Save the single-use backup codes securely. Enrollment retires the user's other sessions and machine credentials. Regenerating backup codes requires the password and an authenticator code. To disable optional MFA, enter the password and either an authenticator or a backup code. A permitted administrator can reset another account's MFA and revoke its sessions and tokens.

Use **Allow two-factor enrollment** and **Enforce two-factor authentication** to set the organization policy. Leaving the enforced-role list empty covers all password accounts. An exempt role or exempt user takes precedence. Enforcement covers every assigned role and takes effect on the next app request. Affected password users must enroll before continuing. Broader enforcement also revokes machine credentials for affected users who have yet to enroll. Enrolled accounts still use their second factor when enrollment is turned off. SSO users follow their IdP's MFA policy.

## General and email settings

General settings control cross-cutting features such as AI reporting and application preferences. Email settings are used for sending messages and notifications.

In the **AI Capabilities** tab, enable AI reporting and choose **Gemini**, **OpenRouter**, **Anthropic**, **OpenAI**, or **Local (OpenAI-compatible)**. Each provider keeps separate credentials and a model ID, so switching providers does not overwrite the previous configuration. Provider keys are encrypted at rest and are write-only: after saving, the field shows a mask and neither administrators nor API clients can retrieve the original value. Leave the mask unchanged to retain the stored key, or replace it to rotate the credential. For Anthropic, create the key in Anthropic Console and enter the exact ID of a Claude model available to the account. For OpenAI, Praetor uses the Responses API and does not require an assistant ID or a preconfigured platform conversation. Use **Check** before saving. AI reporting requests are sent by the server directly to the selected provider.

The local provider uses the OpenAI Chat Completions API and works with servers such as Ollama, vLLM, and LocalAI. Configure a base URL that includes the API prefix, for example `http://inference:11434/v1`, the exact model ID, and a Bearer token only when the server requires one. The endpoint must be reachable from Praetor's backend container: `localhost` means that container, not the user's computer or the Docker host. Use the service/container DNS name or a network address reachable by the backend. Praetor accepts HTTP and HTTPS for LAN deployments, does not follow redirects, and rejects link-local or metadata destinations.

In the **Document codes** tab, administrators with general-settings update permission define the global templates used to generate codes for customer quotes, customer offers, supplier quotes, customer orders, supplier orders, customer invoices, and supplier invoices. Each module has a prefix, a template, and the number of sequence digits (1 to 9, default 4). Available placeholders are `{PREFIX}`, `{YY}`, `{YYYY}`, and `{SEQ}`; `{SEQ}` and a year placeholder (`{YY}` or `{YYYY}`) are required. Literal template text can contain only letters, numbers, underscores, and hyphens, so generated codes remain usable in document URLs. Praetor shows a live preview and rejects blank templates, unknown placeholders, invalid prefixes, or rendered codes longer than the 100-character document-code limit.

In the same tab, **Revision codes** configures the prefix, template, and padding used for sent quote and offer snapshots. The default is prefix `REV`, template `{PREFIX}{SEQ}`, and padding `1`, so the first revision is `REV1`. `{SEQ}` is required and the counter is separate for every individual document rather than per module or year. Changes apply only to future revisions: existing revision codes remain immutable, and assigned numbers stay reserved after a restore.

Counters are separate per module and year and restart from `0001` at the beginning of each year: a new year's sequence is independent from the previous year. Invoices use the **Issue Date** year, while quotes, offers, and orders use the server's current date. Changing a template affects only documents created in the future: existing codes are not renamed.

When a document is created from a source document, Praetor reuses the source code's year and sequence in the target module: a quote `PREV_26_0045` can generate an offer `OFF_26_0045` even if `OFF_26_0044` does not exist. These gaps are expected. The same rule applies to source codes or manual overrides that match the `prefix_year_sequence_...` shape with `_` as separator; a parseable manual override reserves its own module counter at least to the following value. If the inherited target code is already taken, Praetor reports a collision instead of advancing automatically to another sequence. For customer invoices, if an invoice is already linked to the same order, later invoices use the module's sequential counter instead.

In **Branding**, administrators customize the company name and logo. The sidebar always keeps the "PRAETOR" product wordmark and shows the company name in the secondary line under it, replacing the role/workspace label; that same name automatically identifies the client for Internal jobs and stays synchronized when Branding changes. The bottom version label remains "Praetor v...". The uploaded logo replaces both the sidebar icon and the login-screen logo. Logos accept PNG, JPEG, WEBP, or SVG up to 2 MB; leaving a field empty restores the bundled Praetor default. Branding is readable publicly so the login screen can show it before sign-in, but only administrators with the general-settings update permission can change it.

In **Tracking Preferences**, administrators also configure the metadata used by the RIL statement: company name, default start and exit times, lunch-break minutes, Notes options, and Location options. Notes are configured with separate **Code** and **Name** fields; Location options are configured with addable name rows, with the first option used for office days and the second for remote days. The default times populate valid RIL workdays, and the lunch-break value is used to recalculate RIL Hours and PICAP from editable entrance and exit times; none of these settings change existing time entries.

RIL page visibility is managed through the **timesheets.ril.view** role permission. Roles that already had Time Tracker access receive that permission automatically during migration.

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
