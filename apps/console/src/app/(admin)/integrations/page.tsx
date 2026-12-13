'use client';

import { Mail, Sparkles } from 'lucide-react';
import { useContext, useState } from 'react';
import type { FormEvent } from 'react';
import { useQuery } from 'react-query';

import EmailSettings from '@/components/integrations/EmailSettings';
import { UserContext } from '@/context/UserContext';
import apiClient from '@/lib/api/client';

type IntegrationTab = 'email' | 'ai';
type AiSettings = { ai: Record<string, string> | null };

const settingsPath = '/admin/integrations';
const settingsQueryKey = ['platform-integrations'] as const;

const tabs = [
  { id: 'email', label: 'Email', icon: Mail },
  { id: 'ai', label: 'AI', icon: Sparkles },
] as const;

const aiFields = [
  {
    name: 'baseUrl',
    label: 'Provider API URL',
    placeholder: 'https://api.openai.com/v1',
    type: 'url',
  },
  {
    name: 'textModel',
    label: 'Text model ID',
    placeholder: 'Model ID from your provider',
    type: 'text',
  },
  { name: 'apiKey', label: 'API key', placeholder: '', type: 'password' },
];

function AiIntegrationForm({
  saved,
  onUpdate,
}: {
  saved: AiSettings['ai'];
  onUpdate: () => Promise<unknown>;
}) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setPending(true);
    setMessage('');
    setError('');
    try {
      await apiClient.put(
        `${settingsPath}/ai`,
        Object.fromEntries(new FormData(form)),
      );
      form.reset();
      await onUpdate();
      setMessage(
        'Settings saved. Allow a few seconds for them to take effect.',
      );
    } catch (failure: unknown) {
      const status = (failure as { response?: { status?: number } })?.response
        ?.status;
      setError(
        status === 400
          ? 'Check the provider fields and enter the required credentials.'
          : 'Could not save these settings.',
      );
    } finally {
      setPending(false);
    }
  }

  async function reset() {
    setPending(true);
    setMessage('');
    setError('');
    try {
      await apiClient.delete(`${settingsPath}/ai`);
      await onUpdate();
      setMessage('Server defaults will take effect in a few seconds.');
    } catch {
      setError('Could not restore the server defaults.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className='rounded-xl border border-border bg-surface p-5 sm:p-6'>
      <div className='mb-5 flex items-start justify-between gap-3'>
        <div className='flex items-center gap-3'>
          <span className='rounded-lg bg-primary/10 p-2.5 text-primary'>
            <Sparkles className='h-5 w-5' aria-hidden='true' />
          </span>
          <h2 className='text-lg font-semibold text-textPrimary'>
            AI authoring
          </h2>
        </div>
        <span className='rounded-md border border-border px-2 py-1 text-xs font-medium text-textSecondary'>
          {saved ? 'Saved in console' : 'Server defaults'}
        </span>
      </div>
      <p className='mb-5 text-sm text-textSecondary'>
        Connect an OpenAI-compatible model for course, quiz, and page authoring.
      </p>
      <form
        key={JSON.stringify(saved)}
        onSubmit={save}
        className='space-y-4'
        autoComplete='off'
      >
        {aiFields.map((field) => (
          <label
            className='block text-sm font-medium text-textPrimary'
            key={field.name}
          >
            {field.label}
            <input
              className='mt-1.5 h-10 w-full rounded-md border border-border bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary'
              name={field.name}
              type={field.type}
              defaultValue={saved?.[field.name] ?? ''}
              placeholder={
                field.type === 'password' && saved
                  ? 'Enter the key to save changes'
                  : field.placeholder
              }
              autoComplete={field.type === 'password' ? 'new-password' : 'off'}
              disabled={pending}
              required
            />
          </label>
        ))}
        <div className='flex flex-wrap items-center gap-3 pt-1'>
          <button
            type='submit'
            disabled={pending}
            className='rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50'
          >
            Save AI settings
          </button>
          {saved && (
            <button
              type='button'
              disabled={pending}
              onClick={reset}
              className='text-sm font-medium text-textSecondary hover:underline'
            >
              Use server defaults
            </button>
          )}
        </div>
        {message && (
          <p role='status' className='text-sm text-primary'>
            {message}
          </p>
        )}
        {error && (
          <p role='alert' className='text-sm text-red-600'>
            {error}
          </p>
        )}
      </form>
    </section>
  );
}

export default function IntegrationsPage() {
  const { hasRole } = useContext(UserContext);
  const allowed = hasRole('SUPERADMIN');
  const [activeTab, setActiveTab] = useState<IntegrationTab>('email');
  const { data, isLoading, isError, refetch } = useQuery(
    settingsQueryKey,
    async () =>
      (await apiClient.get<{ data: AiSettings }>(settingsPath)).data.data,
    { enabled: allowed && activeTab === 'ai' },
  );

  return (
    <div className='mx-auto max-w-6xl p-5 sm:p-8'>
      <h1 className='text-3xl font-bold text-textPrimary'>Integrations</h1>
      <p className='mb-7 mt-2 text-textSecondary'>
        Manage the platform’s email and AI providers.
      </p>
      {!allowed && (
        <p role='status' className='text-sm text-textSecondary'>
          Super admin access is required.
        </p>
      )}
      {allowed && (
        <>
          <div
            aria-label='Integration settings'
            role='tablist'
            className='mb-6 flex gap-6 border-b border-border'
          >
            {tabs.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                id={`integration-tab-${id}`}
                type='button'
                role='tab'
                aria-selected={activeTab === id}
                aria-controls={`integration-panel-${id}`}
                tabIndex={activeTab === id ? 0 : -1}
                onClick={() => setActiveTab(id)}
                onKeyDown={(event) => {
                  if (
                    !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(
                      event.key,
                    )
                  )
                    return;
                  event.preventDefault();
                  const next =
                    event.key === 'Home'
                      ? 'email'
                      : event.key === 'End'
                        ? 'ai'
                        : id === 'email'
                          ? 'ai'
                          : 'email';
                  setActiveTab(next);
                  document.getElementById(`integration-tab-${next}`)?.focus();
                }}
                className={`flex items-center gap-2 border-b-2 px-2 py-3 text-sm font-semibold ${activeTab === id ? 'border-primary text-primary' : 'border-transparent text-textSecondary hover:text-textPrimary'}`}
              >
                <Icon className='h-4 w-4' aria-hidden='true' />
                {label}
              </button>
            ))}
          </div>
          <div
            role='tabpanel'
            id='integration-panel-email'
            aria-labelledby='integration-tab-email'
            hidden={activeTab !== 'email'}
          >
            {activeTab === 'email' && <EmailSettings />}
          </div>
          <div
            role='tabpanel'
            id='integration-panel-ai'
            aria-labelledby='integration-tab-ai'
            hidden={activeTab !== 'ai'}
            className='max-w-2xl'
          >
            {activeTab === 'ai' && (
              <>
                {isLoading && (
                  <p role='status' className='text-sm text-textSecondary'>
                    Loading AI settings…
                  </p>
                )}
                {isError && (
                  <p role='alert' className='text-sm text-red-600'>
                    Could not load AI settings.
                  </p>
                )}
                {data && (
                  <AiIntegrationForm saved={data.ai} onUpdate={refetch} />
                )}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
