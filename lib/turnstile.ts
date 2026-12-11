type TurnstileOptions = {
  sitekey: string;
  size: 'invisible';
  callback: (token: string) => void;
  'error-callback': () => void;
  'expired-callback': () => void;
};

declare global {
  interface Window {
    turnstile?: {
      render: (container: HTMLElement, options: TurnstileOptions) => string;
      execute: (widgetId: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

let turnstileLoad: Promise<void> | undefined;

export function loadTurnstile(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('turnstile_unavailable'));
  if (window.turnstile) return Promise.resolve();
  if (turnstileLoad) return turnstileLoad;

  const pending = new Promise<void>((resolve, reject) => {
    let script = document.querySelector<HTMLScriptElement>('script[data-turnstile]');
    if (!script) {
      script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.dataset.turnstile = 'true';
    }

    let settled = false;
    const timeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      script!.remove();
      reject(new Error('turnstile_unavailable'));
    }, 15_000);
    const onLoad = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      if (window.turnstile) {
        script!.dataset.loaded = 'true';
        resolve();
      } else {
        script!.remove();
        reject(new Error('turnstile_unavailable'));
      }
    };
    const onError = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      script!.remove();
      reject(new Error('turnstile_unavailable'));
    };

    if (script.dataset.loaded === 'true') {
      onLoad();
      return;
    }
    script.addEventListener('load', onLoad, { once: true });
    script.addEventListener('error', onError, { once: true });
    if (!script.isConnected) document.head.append(script);
  }).finally(() => {
    if (turnstileLoad === pending) turnstileLoad = undefined;
  });
  turnstileLoad = pending;
  return pending;
}

export function requestTurnstileToken(container: HTMLElement, siteKey: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const turnstile = window.turnstile;
    if (!turnstile) {
      reject(new Error('turnstile_unavailable'));
      return;
    }

    let widgetId: string | undefined;
    let settled = false;
    const timeout = window.setTimeout(() => finish(new Error('turnstile_timeout')), 120_000);

    function finish(error?: Error, token?: string) {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      if (widgetId) {
        try {
          turnstile!.remove(widgetId);
        } catch {
          // Removing an expired widget is best-effort; the token result is unchanged.
        }
      }
      if (error) reject(error);
      else if (token) resolve(token);
      else reject(new Error('turnstile_empty_token'));
    }

    try {
      widgetId = turnstile.render(container, {
        sitekey: siteKey,
        size: 'invisible',
        callback: (token) => finish(undefined, token),
        'error-callback': () => finish(new Error('turnstile_failed')),
        'expired-callback': () => finish(new Error('turnstile_expired')),
      });
      turnstile.execute(widgetId);
    } catch {
      finish(new Error('turnstile_failed'));
    }
  });
}
