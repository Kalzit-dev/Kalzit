import type { ExampleSpec } from "./types";

export const PATTERN_SAVE_TEXT = {
  en: {
    server: "SMTP server",
    user: "User name",
    error: "The server rejected the sign-in.",
    test: "Test connection",
    save: "Save",
  },
  de: {
    server: "SMTP-Server",
    user: "Benutzername",
    error: "Der Server hat die Anmeldung abgelehnt.",
    test: "Verbindung testen",
    save: "Speichern",
  },
};

/** Pattern Forms: fields that depend on each other and a connection test, with one Save. */
export const spec: ExampleSpec = { height: 260, align: "stretch" };
