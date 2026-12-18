## Improved

- AI providers, the server's and an organization's own, take a CA certificate in PEM and an opt-in "Don't verify certificate" (Zertifikat nicht prüfen), as data sources do. The option is off by default and only for https:// addresses; turning it on or changing the CA certificate needs the API key again, the provider list marks a provider without the check, and every change is in the audit log without the key or the certificate. See [AI](../../guide/ai.md).

## Checklist for Windows (manual)

- Add an AI provider behind a self-signed https:// certificate (for example a local OpenAI-compatible server behind a reverse proxy): Test connection fails with the certificate error.
- Paste the server's certificate (or its CA) into "CA certificate (PEM)": the test passes and Save stores the provider.
- Remove the CA certificate, turn on "Don't verify certificate" and enter the key again: the warning shows, the test passes, the provider list shows "Certificate not verified", and the audit log has the entry without key or certificate.
