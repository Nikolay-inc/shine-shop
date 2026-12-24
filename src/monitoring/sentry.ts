// The Sentry SDK, loaded only when the build has a DSN. Errors only: no tracing, no replay, no logs, no sessions, no
// automatic breadcrumbs (they would carry addresses and what was tapped) — the trail is the game's own event log.
import {
  addBreadcrumb, browserApiErrorsIntegration, captureException, captureMessage, dedupeIntegration, eventFiltersIntegration, functionToStringIntegration, globalHandlersIntegration,
  httpContextIntegration, init, linkedErrorsIntegration, setContext, setTag, setUser, type BrowserOptions,
} from '@sentry/browser';
import { appShell } from '../app/shell';
import { APP_BUILD, APP_VERSION } from '../version';
import { beforeSend, IGNORE_ERRORS, sentryEnvironment, sentryRelease, type Crumb } from './rules';

/** In the app the reports go through the native SDK, which also catches crashes of the app itself (11.1). */
export async function start(dsn: string, tags: () => Record<string, string>) {
  const options: BrowserOptions = {
    dsn,
    release: sentryRelease(APP_VERSION),
    dist: String(APP_BUILD),
    environment: sentryEnvironment(import.meta.env, appShell),
    // the SDK collects all of this unless told not to
    dataCollection: { userInfo: false, cookies: false, httpHeaders: { request: { allow: ['User-Agent'] }, response: false }, httpBodies: [], urlQueryParams: false },
    sendClientReports: false,
    ignoreErrors: IGNORE_ERRORS,
    maxBreadcrumbs: 50,
    beforeSend: (event) => beforeSend(event, tags()),
  };
  if (import.meta.env.MODE === 'app' && appShell.platform) {
    const app = await import('@sentry/capacitor');
    app.init({ ...options, integrations: (all) => all.filter((i) => i.name !== 'Breadcrumbs') }, init);
    return;
  }
  init({
    ...options,
    defaultIntegrations: false,
    integrations: [
      eventFiltersIntegration(), functionToStringIntegration(), browserApiErrorsIntegration(), globalHandlersIntegration(), linkedErrorsIntegration(), dedupeIntegration(), httpContextIntegration(),
    ],
  });
}

export const user = (id: string) => setUser({ id });
export const crumb = (c: Crumb) => addBreadcrumb({ ...c, level: 'info' });
export const error = (e: unknown, tags?: Record<string, string>, extra?: Record<string, unknown>) => captureException(e, { tags, extra });
/** `kind` groups the reports: one issue per kind of failure, not per wording. */
export const problem = (kind: string, message: string, tags: Record<string, string>, extra?: Record<string, unknown>) =>
  captureMessage(message, { level: 'error', fingerprint: [kind, tags.gl ?? ''], tags: { ...tags, problem: kind }, extra });
export function device(context: Record<string, unknown>, gpu: string) {
  setContext('graphics', context);
  setTag('gpu', gpu.slice(0, 200));
}
