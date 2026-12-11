'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { Constants } from '@/lib/database.types';
import { createClient } from '@/lib/supabase/client';
import { hasSupabaseEnv } from '@/lib/supabase/env';
import { DEATH_CAUSES, DESIGNS, tombCreateSchema } from '@/supabase/functions/_shared/schemas.ts';
import { loadTurnstile, requestTurnstileToken } from '@/lib/turnstile';
import { Tombstone } from './tombstone';

const PALETTES = Constants.public.Enums.tomb_palette;
const FORM_FIELDS = [
  'project_name',
  'github_username',
  'description',
  'death_cause',
  'death_note',
  'memorable',
  'repo_url',
  'live_url',
] as const;

type FormField = (typeof FORM_FIELDS)[number];
type FieldErrors = Partial<Record<FormField, string>>;
type Locale = 'en' | 'es';

function isFormField(value: string): value is FormField {
  return FORM_FIELDS.some((field) => field === value);
}

function isResponse(value: unknown): value is Response {
  return typeof value === 'object' && value !== null && 'clone' in value && typeof value.clone === 'function';
}

async function readFunctionError(error: unknown): Promise<{ code?: string; fields?: string[] }> {
  if (typeof error !== 'object' || error === null || !('context' in error)) return {};
  const context = error.context;
  if (!isResponse(context)) return {};

  try {
    const body: unknown = await context.clone().json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return {};
    const result = body as Record<string, unknown>;
    return {
      code: typeof result.code === 'string' ? result.code : undefined,
      fields: Array.isArray(result.fields)
        ? result.fields.filter((field): field is string => typeof field === 'string')
        : undefined,
    };
  } catch {
    return {};
  }
}

export function TombCreateForm({ locale }: { locale: Locale }) {
  const t = useTranslations('Bury');
  const tombText = useTranslations('Tomb');
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const captchaRef = useRef<HTMLDivElement>(null);
  const [projectName, setProjectName] = useState('');
  const [githubUsername, setGithubUsername] = useState('');
  const [design, setDesign] = useState<(typeof DESIGNS)[number]>('arch');
  const [palette, setPalette] = useState<(typeof PALETTES)[number]>('granite');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!hasSupabaseEnv()) return;
    let active = true;

    async function loadGitHubUsername() {
      try {
        const supabase = createClient();
        const { data, error } = await supabase.auth.getUser();
        if (!active || error) return;
        const identity = data.user?.identities?.find((item) => item.provider === 'github');
        const username = identity?.identity_data?.user_name;
        if (typeof username === 'string') {
          setGithubUsername((current) => current || username);
        }
      } catch {
        // Keep the field editable when the saved GitHub identity is unavailable.
      }
    }

    void loadGitHubUsername();
    return () => { active = false; };
  }, []);

  function showFirstInvalidField(errors: FieldErrors) {
    if (Object.keys(errors).length === 0) return;
    requestAnimationFrame(() => {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    });
  }

  function validationMessage(code: string): string {
    switch (code) {
      case 'validation.too_short': return t('validation.tooShort');
      case 'validation.too_long': return t('validation.tooLong');
      case 'validation.github_username': return t('validation.githubUsername');
      case 'validation.repo_url': return t('validation.repoUrl');
      case 'validation.live_url': return t('validation.liveUrl');
      case 'validation.invalid_characters': return t('validation.invalidCharacters');
      default: return t('validation.invalid');
    }
  }

  function edgeMessage(code?: string): string {
    switch (code) {
      case 'errors.validation': return t('errors.validation');
      case 'errors.rate_limited': return t('errors.rateLimited');
      case 'errors.content_rejected': return t('errors.contentRejected');
      default: return t('errors.failed');
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setMessage('');
    setFieldErrors({});

    const formData = new FormData(event.currentTarget);
    const parsed = tombCreateSchema.safeParse({
      project_name: formData.get('project_name'),
      github_username: formData.get('github_username'),
      description: formData.get('description'),
      death_cause: formData.get('death_cause'),
      death_note: formData.get('death_note'),
      memorable: formData.get('memorable'),
      repo_url: formData.get('repo_url'),
      live_url: formData.get('live_url'),
      design,
      palette,
      locale,
    });

    if (!parsed.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? '');
        if (isFormField(field) && !nextErrors[field]) nextErrors[field] = validationMessage(issue.message);
      }
      setFieldErrors(nextErrors);
      setMessage(t('errors.validation'));
      showFirstInvalidField(nextErrors);
      return;
    }

    if (!hasSupabaseEnv()) {
      setMessage(t('unavailable'));
      return;
    }

    setBusy(true);
    try {
      const supabase = createClient();
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;

      if (!sessionData.session) {
        const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
        if (!siteKey || !captchaRef.current) {
          setMessage(t('errors.captchaUnavailable'));
          return;
        }
        await loadTurnstile();
        const captchaToken = await requestTurnstileToken(captchaRef.current, siteKey);
        const { error: signInError } = await supabase.auth.signInAnonymously({ options: { captchaToken } });
        if (signInError) {
          setMessage(t('errors.anonymousSignIn'));
          return;
        }
      }

      const { data, error } = await supabase.functions.invoke('tomb', { body: parsed.data });
      if (error) {
        const result = await readFunctionError(error);
        if (result.code === 'errors.validation' && result.fields?.length) {
          const nextErrors: FieldErrors = {};
          for (const field of result.fields) {
            if (isFormField(field)) nextErrors[field] = t('validation.invalid');
          }
          setFieldErrors(nextErrors);
          showFirstInvalidField(nextErrors);
        }
        setMessage(edgeMessage(result.code));
        return;
      }

      const slug = data && typeof data === 'object' && 'slug' in data ? data.slug : undefined;
      if (typeof slug !== 'string' || !/^[A-Za-z0-9_-]{10}$/.test(slug)) {
        throw new Error('invalid_tomb_response');
      }
      router.push(`/t/${slug}?created=1`);
    } catch (error) {
      const isCaptchaError = error instanceof Error && error.message.startsWith('turnstile_');
      setMessage(isCaptchaError ? t('errors.captchaUnavailable') : t('errors.failed'));
    } finally {
      setBusy(false);
    }
  }

  function describedBy(field: FormField) {
    const ids = [];
    if (field === 'github_username') ids.push('github_username-hint');
    if (fieldErrors[field]) ids.push(`${field}-error`);
    return ids.length > 0 ? ids.join(' ') : undefined;
  }

  return (
    <div className="bury-layout">
      <form ref={formRef} className="panel bury-form" onSubmit={submit} noValidate>
        <div className="form-fields">
          <div className="form-field">
            <label htmlFor="project_name">{t('fields.projectName')}</label>
            <input
              id="project_name"
              name="project_name"
              autoComplete="off"
              minLength={2}
              maxLength={80}
              required
              aria-invalid={Boolean(fieldErrors.project_name)}
              aria-describedby={describedBy('project_name')}
              onChange={(event) => setProjectName(event.currentTarget.value)}
            />
            {fieldErrors.project_name && <p className="field-error" id="project_name-error">{fieldErrors.project_name}</p>}
          </div>

          <div className="form-field">
            <label htmlFor="github_username">{t('fields.githubUsername')}</label>
            <div className="input-prefix">
              <span aria-hidden="true">@</span>
              <input
                id="github_username"
                name="github_username"
                autoComplete="username"
                maxLength={39}
                required
                value={githubUsername}
                onChange={(event) => setGithubUsername(event.currentTarget.value)}
                aria-invalid={Boolean(fieldErrors.github_username)}
                aria-describedby={describedBy('github_username')}
              />
            </div>
            <p className="field-hint" id="github_username-hint">{t('fields.githubUsernameHint')}</p>
            {fieldErrors.github_username && <p className="field-error" id="github_username-error">{fieldErrors.github_username}</p>}
          </div>

          <div className="form-field form-field-wide">
            <label htmlFor="description">{t('fields.description')}</label>
            <textarea
              id="description"
              name="description"
              rows={4}
              maxLength={500}
              aria-invalid={Boolean(fieldErrors.description)}
              aria-describedby={describedBy('description')}
            />
            {fieldErrors.description && <p className="field-error" id="description-error">{fieldErrors.description}</p>}
          </div>

          <div className="form-field form-field-wide">
            <label htmlFor="death_cause">{t('fields.deathCause')}</label>
            <select
              id="death_cause"
              name="death_cause"
              defaultValue=""
              required
              aria-invalid={Boolean(fieldErrors.death_cause)}
              aria-describedby={describedBy('death_cause')}
            >
              <option value="" disabled>{t('chooseCause')}</option>
              {DEATH_CAUSES.map((cause) => (
                <option value={cause} key={cause}>{tombText(`deathCause.${cause}`)}</option>
              ))}
            </select>
            {fieldErrors.death_cause && <p className="field-error" id="death_cause-error">{fieldErrors.death_cause}</p>}
          </div>

          <div className="form-field form-field-wide">
            <label htmlFor="death_note">{t('fields.deathNote')}</label>
            <textarea
              id="death_note"
              name="death_note"
              rows={3}
              maxLength={280}
              aria-invalid={Boolean(fieldErrors.death_note)}
              aria-describedby={describedBy('death_note')}
            />
            {fieldErrors.death_note && <p className="field-error" id="death_note-error">{fieldErrors.death_note}</p>}
          </div>

          <div className="form-field form-field-wide">
            <label htmlFor="memorable">{t('fields.memorable')}</label>
            <textarea
              id="memorable"
              name="memorable"
              rows={3}
              maxLength={280}
              aria-invalid={Boolean(fieldErrors.memorable)}
              aria-describedby={describedBy('memorable')}
            />
            {fieldErrors.memorable && <p className="field-error" id="memorable-error">{fieldErrors.memorable}</p>}
          </div>

          <div className="form-field">
            <label htmlFor="repo_url">{t('fields.repoUrl')}</label>
            <input
              id="repo_url"
              name="repo_url"
              type="url"
              inputMode="url"
              maxLength={200}
              placeholder="https://github.com/owner/project"
              aria-invalid={Boolean(fieldErrors.repo_url)}
              aria-describedby={describedBy('repo_url')}
            />
            {fieldErrors.repo_url && <p className="field-error" id="repo_url-error">{fieldErrors.repo_url}</p>}
          </div>

          <div className="form-field">
            <label htmlFor="live_url">{t('fields.liveUrl')}</label>
            <input
              id="live_url"
              name="live_url"
              type="url"
              inputMode="url"
              maxLength={200}
              placeholder="https://example.com"
              aria-invalid={Boolean(fieldErrors.live_url)}
              aria-describedby={describedBy('live_url')}
            />
            {fieldErrors.live_url && <p className="field-error" id="live_url-error">{fieldErrors.live_url}</p>}
          </div>

          <fieldset className="form-field form-field-wide choice-fieldset">
            <legend>{t('fields.design')}</legend>
            <div className="design-choices">
              {DESIGNS.map((choice) => (
                <button
                  key={choice}
                  className={`design-choice${design === choice ? ' is-selected' : ''}`}
                  type="button"
                  aria-pressed={design === choice}
                  onClick={() => setDesign(choice)}
                >
                  <Tombstone
                    name={projectName || t('previewName')}
                    design={choice}
                    palette={palette}
                    size="small"
                  />
                  <span>{tombText(`design.${choice}`)}</span>
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="form-field form-field-wide choice-fieldset">
            <legend>{t('fields.palette')}</legend>
            <div className="palette-choices">
              {PALETTES.map((choice) => (
                <button
                  key={choice}
                  className={`palette-choice${palette === choice ? ' is-selected' : ''}`}
                  type="button"
                  aria-pressed={palette === choice}
                  onClick={() => setPalette(choice)}
                >
                  <span className={`palette-swatch palette-${choice}`} aria-hidden="true" />
                  <span>{tombText(`palette.${choice}`)}</span>
                </button>
              ))}
            </div>
          </fieldset>
        </div>

        <p className="form-message" role="alert">{message}</p>
        <div ref={captchaRef} className="captcha-widget" />
        <button className="btn btn-primary bury-submit" type="submit" disabled={busy}>
          {busy ? t('submitting') : t('submit')}
        </button>
      </form>

      <aside className="panel bury-preview" aria-labelledby="bury-preview-heading">
        <h2 id="bury-preview-heading">{t('preview')}</h2>
        <Tombstone
          name={projectName.trim() || t('previewName')}
          design={design}
          palette={palette}
          size="large"
        />
        <p>{projectName.trim() || t('previewName')}</p>
        <p className="preview-caption">{tombText(`design.${design}`)} · {tombText(`palette.${palette}`)}</p>
      </aside>
    </div>
  );
}
