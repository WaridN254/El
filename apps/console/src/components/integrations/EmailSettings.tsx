import { Cloud, Mail, Send, Server } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useQuery } from 'react-query';

import apiClient from '@/lib/api/client';

const endpoint = '/admin/integrations/email-delivery';
const inputClass =
  'mt-1.5 h-10 w-full rounded-md border border-border bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-60';
const primaryButton =
  'rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const secondaryButton =
  'rounded-md border border-border px-4 py-2 text-sm font-semibold text-textPrimary hover:bg-bgGray disabled:opacity-50';

interface Field {
  name: string;
  label: string;
  type: 'text' | 'email' | 'password';
  placeholder?: string;
}

const fieldsByProvider = {
  ses: [
    {
      name: 'region',
      label: 'AWS region',
      type: 'text',
      placeholder: 'us-east-1',
    },
    { name: 'accessKeyId', label: 'AWS access key ID', type: 'password' },
    {
      name: 'secretAccessKey',
      label: 'AWS secret access key',
      type: 'password',
    },
  ],
  resend: [{ name: 'apiKey', label: 'Resend API key', type: 'password' }],
  brevo: [{ name: 'apiKey', label: 'Brevo API key', type: 'password' }],
  smtp: [
    {
      name: 'host',
      label: 'SMTP host',
      type: 'text',
      placeholder: 'smtp.example.com',
    },
    { name: 'username', label: 'SMTP username', type: 'password' },
    { name: 'password', label: 'SMTP password', type: 'password' },
  ],
} satisfies Record<string, Field[]>;

const providers = {
  ses: {
    name: 'Amazon SES',
    description: 'AWS transactional email',
    icon: Cloud,
  },
  resend: {
    name: 'Resend',
    description: 'Transactional email API',
    icon: Send,
  },
  brevo: {
    name: 'Brevo',
    description: 'Transactional email API or SMTP',
    icon: Mail,
  },
  smtp: {
    name: 'Generic SMTP',
    description: 'Connect an SMTP server',
    icon: Server,
  },
};

type Provider = keyof typeof providers;
const providerIds = Object.keys(providers) as Provider[];

interface SavedProvider {
  config: Record<string, string | number> | null;
  configured: boolean;
  saved: boolean;
  enabled: boolean;
  lastTest: 'checked' | 'accepted' | 'failed' | null;
  checkedAt: string | null;
  verifiedAt: string | null;
  pendingRoutingUpdate: boolean;
}

interface EmailDeliveryView {
  providers: Record<Provider, SavedProvider>;
  primary: Provider | null;
  fallback: Provider | null;
  legacySesSource: 'console' | 'environment';
}

function displayError(error: unknown, fallback: string) {
  return (
    (error as { response?: { data?: { error?: { message?: string } } } })
      ?.response?.data?.error?.message || fallback
  );
}

function ProviderForm({
  provider,
  saved,
  onUpdate,
}: {
  provider: Provider;
  saved: SavedProvider;
  onUpdate: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [formRevision, setFormRevision] = useState(0);
  const savedBrevoTransport =
    saved.config?.transport === 'smtp' ? 'smtp' : 'api';
  const [brevoTransport, setBrevoTransport] = useState<'api' | 'smtp'>(
    savedBrevoTransport,
  );
  const isBrevoSmtp = provider === 'brevo' && brevoTransport === 'smtp';
  const hasSavedCredentials =
    saved.configured &&
    (provider !== 'brevo' || brevoTransport === savedBrevoTransport);
  const connectionFields: Field[] = isBrevoSmtp
    ? [
        { name: 'username', label: 'Login', type: 'text' },
        { name: 'password', label: 'SMTP Key', type: 'password' },
      ]
    : fieldsByProvider[provider];
  const fields: Field[] = [
    ...connectionFields,
    {
      name: 'fromEmail',
      label: 'Verified sender email',
      type: 'email',
      placeholder: 'notifications@example.com',
    },
    {
      name: 'fromName',
      label: 'Sender name',
      type: 'text',
      placeholder: 'Your platform name',
    },
  ];

  async function run(
    operation: () => Promise<unknown>,
    success: string,
    fallback: string,
    afterSave?: () => void,
  ) {
    setMessage('');
    setError('');
    setBusy(true);
    try {
      await operation();
      await onUpdate();
      afterSave?.();
      setMessage(success);
    } catch (failure) {
      setError(displayError(failure, fallback));
      await onUpdate();
    } finally {
      setBusy(false);
    }
  }

  const path = `${endpoint}/providers/${provider}`;
  const testStatus =
    saved.lastTest === 'accepted'
      ? 'Test email accepted'
      : saved.lastTest === 'checked'
        ? 'Connection checked'
        : saved.lastTest === 'failed'
          ? 'Last test failed'
          : saved.configured
            ? 'Awaiting test'
            : 'Setup required';

  return (
    <section className='rounded-xl border border-border bg-surface p-5 sm:p-6'>
      <div className='mb-5 flex flex-wrap items-start justify-between gap-3'>
        <div>
          <h2 className='text-lg font-semibold text-textPrimary'>
            {providers[provider].name}
          </h2>
          <p className='mt-1 text-sm text-textSecondary'>{testStatus}</p>
        </div>
        <label className='flex items-center gap-2 text-sm font-medium text-textPrimary'>
          <input
            type='checkbox'
            role='switch'
            checked={saved.enabled}
            disabled={busy || !saved.saved}
            onChange={(event) => {
              const enabled = event.target.checked;
              void run(
                () => apiClient.patch(path, { enabled }),
                enabled ? 'Provider enabled.' : 'Provider disabled.',
                'Could not change provider status.',
              );
            }}
            className='rounded border-border text-primary'
          />
          Enabled
        </label>
      </div>
      <form
        key={formRevision}
        aria-label='Provider settings'
        autoComplete='off'
        className='space-y-4'
        onChange={() => setEditing(true)}
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          const fields = Object.fromEntries(new FormData(event.currentTarget));
          const payload = isBrevoSmtp
            ? { ...fields, port: Number(fields.port), encryption: 'starttls' }
            : provider === 'smtp'
              ? { ...fields, port: Number(fields.port) }
              : fields;
          void run(
            () => apiClient.put(path, payload),
            'Configuration saved. Test it before applying routing.',
            'Could not save the provider settings.',
            () => {
              setEditing(false);
              setFormRevision((value) => value + 1);
            },
          );
        }}
      >
        <fieldset disabled={busy} className='grid gap-4 sm:grid-cols-2'>
          {provider === 'brevo' && (
            <label className='block text-sm font-medium text-textPrimary sm:col-span-2'>
              Connection method
              <select
                name='transport'
                value={brevoTransport}
                onChange={(event) =>
                  setBrevoTransport(
                    event.target.value === 'smtp' ? 'smtp' : 'api',
                  )
                }
                className={inputClass}
              >
                <option value='api'>API key</option>
                <option value='smtp'>SMTP</option>
              </select>
            </label>
          )}
          {isBrevoSmtp && (
            <>
              <label className='block text-sm font-medium text-textPrimary'>
                SMTP Server
                <input
                  name='host'
                  value='smtp-relay.brevo.com'
                  readOnly
                  className={inputClass}
                />
              </label>
              <label className='block text-sm font-medium text-textPrimary'>
                Port
                <input
                  name='port'
                  type='number'
                  value={587}
                  readOnly
                  className={inputClass}
                />
              </label>
            </>
          )}
          {fields.map((field) => {
            const isCredential =
              field.type === 'password' || field.name === 'username';
            return (
              <label
                className='block text-sm font-medium text-textPrimary'
                key={field.name}
              >
                {field.label}
                <input
                  name={field.name}
                  type={field.type}
                  className={inputClass}
                  defaultValue={
                    isCredential ? '' : (saved.config?.[field.name] ?? '')
                  }
                  placeholder={
                    isCredential && hasSavedCredentials
                      ? 'Leave blank to keep saved value'
                      : field.placeholder
                  }
                  autoComplete={
                    field.type === 'password' ? 'new-password' : 'off'
                  }
                  required={
                    field.name !== 'fromName' &&
                    (!isCredential || !hasSavedCredentials)
                  }
                />
              </label>
            );
          })}
          {provider === 'smtp' && (
            <>
              <label className='block text-sm font-medium text-textPrimary'>
                SMTP port
                <select
                  name='port'
                  defaultValue={saved.config?.port ?? 587}
                  className={inputClass}
                >
                  {[25, 465, 587, 2525].map((port) => (
                    <option key={port} value={port}>
                      {port}
                    </option>
                  ))}
                </select>
              </label>
              <label className='block text-sm font-medium text-textPrimary'>
                Encryption
                <select
                  name='encryption'
                  defaultValue={saved.config?.encryption ?? 'starttls'}
                  className={inputClass}
                >
                  <option value='starttls'>STARTTLS</option>
                  <option value='tls'>TLS (implicit)</option>
                </select>
              </label>
            </>
          )}
        </fieldset>
        <button type='submit' disabled={busy} className={primaryButton}>
          Save configuration
        </button>
      </form>
      <div className='mt-6 border-t border-border pt-5'>
        <h3 className='text-sm font-semibold text-textPrimary'>
          Test saved configuration
        </h3>
        <p className='mt-1 text-sm text-textSecondary'>
          {editing
            ? 'Save your changes before testing.'
            : provider === 'resend' || provider === 'ses'
              ? 'If your credentials only allow sending, use Send test email.'
              : 'Send a test email before selecting this provider for delivery.'}
        </p>
        <button
          type='button'
          disabled={busy || editing || !saved.configured}
          onClick={() =>
            void run(
              () => apiClient.post(`${path}/test`, {}),
              'Connection check passed.',
              'Connection check failed.',
            )
          }
          className={`mt-3 ${secondaryButton}`}
        >
          Test connection
        </button>
        <form
          className='mt-4 flex flex-wrap items-end gap-3'
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            const recipient = new FormData(event.currentTarget).get(
              'recipient',
            );
            void run(
              () => apiClient.post(`${path}/test`, { recipient }),
              'The provider accepted the test email. Check the recipient’s inbox.',
              'Could not send the test email.',
            );
          }}
        >
          <label className='min-w-0 flex-1 text-sm font-medium text-textPrimary'>
            Test recipient
            <input
              name='recipient'
              type='email'
              placeholder='you@example.com'
              className={inputClass}
              required
              disabled={busy || editing || !saved.configured}
            />
          </label>
          <button
            type='submit'
            className={`h-10 ${secondaryButton}`}
            disabled={busy || editing || !saved.configured}
          >
            Send test email
          </button>
        </form>
        {message && (
          <p role='status' className='mt-3 text-sm text-primary'>
            {message}
          </p>
        )}
        {error && (
          <p role='alert' className='mt-3 text-sm text-red-600'>
            {error}
          </p>
        )}
      </div>
    </section>
  );
}

function DeliveryRouting({
  data,
  onUpdate,
}: {
  data: EmailDeliveryView;
  onUpdate: () => Promise<unknown>;
}) {
  const [primary, setPrimary] = useState<Provider | ''>(data.primary ?? '');
  const [fallback, setFallback] = useState<Provider | ''>(data.fallback ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const eligible = (id: Provider) =>
    data.providers[id].enabled && Boolean(data.providers[id].verifiedAt);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    setError('');
    try {
      await apiClient.put(`${endpoint}/routing`, {
        primary: primary || null,
        fallback: fallback || null,
      });
      await onUpdate();
      setMessage('Routing saved. Changes take effect within a few seconds.');
    } catch (failure) {
      setError(displayError(failure, 'Could not apply delivery routing.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={save}
      className='space-y-4 rounded-xl border border-border bg-surface p-5 sm:p-6'
    >
      <div>
        <h2 className='text-lg font-semibold text-textPrimary'>
          Delivery routing
        </h2>
        <p className='mt-1 text-sm text-textSecondary'>
          Enable a provider and send a successful test email before selecting
          it.
        </p>
      </div>
      <label className='block text-sm font-medium text-textPrimary'>
        Primary provider
        <select
          className={inputClass}
          value={primary}
          disabled={busy}
          onChange={(event) => {
            const next = event.target.value as Provider | '';
            setPrimary(next);
            if (!next || next === fallback) setFallback('');
          }}
        >
          <option value=''>
            Existing Amazon SES{' '}
            {data.legacySesSource === 'console'
              ? 'settings'
              : 'server defaults'}
          </option>
          {providerIds.map((id) => (
            <option key={id} value={id} disabled={!eligible(id)}>
              {providers[id].name}
            </option>
          ))}
        </select>
      </label>
      <label className='block text-sm font-medium text-textPrimary'>
        Fallback provider
        <select
          className={inputClass}
          value={fallback}
          disabled={busy || !primary}
          onChange={(event) => setFallback(event.target.value as Provider | '')}
        >
          <option value=''>None</option>
          {providerIds
            .filter((id) => id !== primary)
            .map((id) => (
              <option key={id} value={id} disabled={!eligible(id)}>
                {providers[id].name}
              </option>
            ))}
        </select>
      </label>
      <p className='text-sm text-textSecondary'>
        Fallback uses the same verified sender and runs only when the primary
        explicitly declines temporarily.
      </p>
      {providerIds.some((id) => data.providers[id].pendingRoutingUpdate) && (
        <p role='status' className='text-sm text-warning'>
          Test changed credentials and apply routing to use them for live email.
        </p>
      )}
      <button type='submit' disabled={busy} className={primaryButton}>
        Apply routing
      </button>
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
  );
}

export default function EmailSettings() {
  const [selected, setSelected] = useState<Provider>('ses');
  const { data, isError, refetch } = useQuery(
    ['platform-email-delivery'],
    async () =>
      (await apiClient.get<{ data: EmailDeliveryView }>(endpoint)).data.data,
  );

  if (isError)
    return (
      <button
        type='button'
        onClick={() => refetch()}
        className={secondaryButton}
      >
        Could not load email providers. Retry
      </button>
    );
  if (!data)
    return (
      <p role='status' className='text-sm text-textSecondary'>
        Loading email providers…
      </p>
    );

  return (
    <div className='space-y-5'>
      <div
        aria-label='Email providers'
        role='group'
        className='grid gap-3 sm:grid-cols-2 xl:grid-cols-4'
      >
        {providerIds.map((id) => {
          const { name, description, icon: Icon } = providers[id];
          return (
            <button
              key={id}
              type='button'
              aria-pressed={selected === id}
              onClick={() => setSelected(id)}
              className={`flex min-w-0 items-start gap-3 rounded-xl border p-4 text-left focus-visible:ring-2 focus-visible:ring-primary ${selected === id ? 'border-primary bg-primary/5' : 'border-border bg-surface hover:bg-bgGray'}`}
            >
              <Icon
                className='mt-0.5 h-5 w-5 shrink-0 text-primary'
                aria-hidden='true'
              />
              <span>
                <span className='block text-sm font-semibold text-textPrimary'>
                  {name}
                </span>
                <span className='mt-1 block text-xs text-textSecondary'>
                  {description}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <div className='grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]'>
        <ProviderForm
          key={selected}
          provider={selected}
          saved={data.providers[selected]}
          onUpdate={refetch}
        />
        <DeliveryRouting
          key={`${data.primary}:${data.fallback}`}
          data={data}
          onUpdate={refetch}
        />
      </div>
    </div>
  );
}
