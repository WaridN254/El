CREATE TABLE platform_email_attempts (
    attempt_key text PRIMARY KEY,
    state text NOT NULL CHECK (state IN ('sending', 'accepted', 'unknown')),
    provider_message_id text,
    created_at timestamptz NOT NULL DEFAULT now()
);
