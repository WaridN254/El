CREATE TABLE platform_integrations (
    provider text PRIMARY KEY,
    settings_ciphertext text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);
