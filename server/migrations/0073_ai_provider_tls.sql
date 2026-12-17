-- TLS of an AI provider, as for data sources (`datasources::tls`): a CA certificate in PEM that is
-- trusted next to the platform's certificates (not a secret, like a data source's `caCert`), and
-- the opt-in "Don't verify certificate" (1 = any certificate). Changing either needs the API key
-- again; both are audited without their content.
ALTER TABLE ai_providers ADD COLUMN ca_cert TEXT;
ALTER TABLE ai_providers ADD COLUMN tls_skip_verify BIGINT NOT NULL DEFAULT 0;
