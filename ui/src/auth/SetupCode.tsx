import { type ReactNode, useId, useRef, useState } from "react";
import type { ServerOs, SetupCodeHint } from "../api/auth";
import { Button } from "../components/Button";
import { FieldHint } from "../components/Field";
import { Icon, type IconName } from "../components/Icon";
import { TabPanel, Tabs } from "../components/Tabs";
import { type MessageKey, useI18n } from "../i18n/i18n";
import { writeClipboard } from "../lib/clipboard";
import "./auth.css";

/**
 * The default places of the setup code, per system. Only the defaults are shown: before anyone
 * signs in, the page never names this server's real paths.
 */
export const CODE_PATHS = {
  windows: "C:\\ProgramData\\Kalzit\\data\\setup-token.txt",
  linux: "/var/lib/kalzit/setup-token.txt",
} as const;
/**
 * The file is readable only by administrators (Windows) or root and the service user (Linux), so
 * each system gets the command that reads it with those rights, and `kalzit setup-code`, which
 * also finds a data folder of its own.
 */
export const READ_COMMANDS = {
  windows: {
    file: `Get-Content "${CODE_PATHS.windows}"`,
    cli: '& "C:\\Program Files\\Kalzit\\kalzit.exe" setup-code',
  },
  linux: {
    file: `sudo cat ${CODE_PATHS.linux}`,
    cli: "sudo kalzit setup-code",
  },
} as const;
export const DOCKER_COMMAND = "docker exec kalzit kalzit setup-code";
export const COMPOSE_COMMAND = "docker compose exec kalzit kalzit setup-code";
export const JOURNAL_COMMAND = "journalctl -u kalzit";
export const LOG_LINE = `INFO first start: open Kalzit in the browser and enter the setup code from ${CODE_PATHS.linux}`;
const FIXED_VARIABLE = "KALZIT_SETUP_TOKEN";

type Way = "file" | "log" | "docker" | "fixed";
const WAYS: readonly {
  way: Way;
  icon: IconName;
  label: MessageKey;
  /** For a phone, where the whole label has no room. */
  short?: MessageKey;
}[] = [
  {
    way: "file",
    icon: "file",
    label: "access.setup.where.file",
  },
  {
    way: "log",
    icon: "log",
    label: "access.setup.where.log",
    short: "access.setup.where.logShort",
  },
  {
    way: "docker",
    icon: "terminal",
    label: "access.setup.where.docker",
  },
  {
    way: "fixed",
    icon: "code",
    label: "access.setup.where.fixed",
    short: "access.setup.where.fixedShort",
  },
];

/**
 * "Where do I find the code?": one tab per way of installing, the one that fits how this server
 * runs chosen first (the server's hint: container, fixed code, else the file).
 */
export function CodeWhere({
  hint,
  os,
}: {
  hint: SetupCodeHint | undefined;
  os?: ServerOs | undefined;
}) {
  const { t } = useI18n();
  const id = useId();
  const [way, setWay] = useState<Way>(hint ?? "file");

  let body: ReactNode;
  if (way === "file" && os !== undefined) {
    // The server's own system: the command that reads the protected file, ready to copy.
    body = (
      <>
        <p className="code-where__text">
          {t(os === "windows" ? "access.setup.where.windowsText" : "access.setup.where.linuxText")}
        </p>
        <CopyWell text={READ_COMMANDS[os].file} />
        <p className="code-where__text">{t("access.setup.where.cliText")}</p>
        <CopyWell text={READ_COMMANDS[os].cli} />
        <FieldHint>{t("access.setup.where.commandDefaults")}</FieldHint>
      </>
    );
  } else if (way === "file") {
    body = (
      <>
        <p className="code-where__text">{t("access.setup.where.fileText")}</p>
        <CopyWell os="Windows" text={CODE_PATHS.windows} />
        <CopyWell os="Linux" text={CODE_PATHS.linux} />
        <FieldHint>{t("access.setup.where.fileDefaults")}</FieldHint>
      </>
    );
  } else if (way === "log") {
    body = (
      <>
        <p className="code-where__text">{t("access.setup.where.logText")}</p>
        <div className="code-well code-well--wrap">
          <span className="code-well__text">{LOG_LINE}</span>
        </div>
        <FieldHint>
          {fill(t("access.setup.where.logHint", { command: "\u0000" }), JOURNAL_COMMAND)}
        </FieldHint>
      </>
    );
  } else if (way === "docker") {
    body = (
      <>
        <p className="code-where__text">{t("access.setup.where.dockerText")}</p>
        <CopyWell text={DOCKER_COMMAND} />
        <FieldHint>
          {fill(t("access.setup.where.dockerCompose", { command: "\u0000" }), COMPOSE_COMMAND)}
        </FieldHint>
      </>
    );
  } else {
    body = (
      <p className="code-where__text">
        {fill(t("access.setup.where.fixedText", { variable: "\u0000" }), FIXED_VARIABLE)}
      </p>
    );
  }

  return (
    <section className="code-where" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="access__subhead">
        {t("access.setup.where.title")}
      </h2>
      <Tabs
        label={t("access.setup.where.title")}
        idBase={id}
        appearance="frame"
        tabs={WAYS.map((candidate) => ({
          key: candidate.way,
          label: t(candidate.label),
          icon: candidate.icon,
          short: candidate.short === undefined ? undefined : t(candidate.short),
        }))}
        value={way}
        onChange={setWay}
      />
      <TabPanel idBase={id} value={way}>
        <div className="code-where__panel">{body}</div>
      </TabPanel>
    </section>
  );
}

/**
 * The setup code from an address fragment `#code=...` (a link opened on the server itself, for
 * example by `kalzit setup-code --url`). The fragment never reaches the server or its logs.
 * Only letters, digits, dashes and spaces count; anything else is no code.
 */
export function codeFromFragment(hash: string): string | null {
  const code = new URLSearchParams(hash.replace(/^#/, "")).get("code")?.trim() ?? "";
  return code !== "" && code.length <= 200 && /^[A-Za-z0-9 -]+$/.test(code) ? code : null;
}

/** A translated text with one placeholder (marked by a NUL) shown as code. */
function fill(text: string, code: string): ReactNode {
  const [before = "", after = ""] = text.split("\u0000");
  return (
    <>
      {before}
      <code className="access__code">{code}</code>
      {after}
    </>
  );
}

/** A path or command in a well, cut with an ellipsis when narrow, copied whole. */
function CopyWell({ text, os }: { text: string; os?: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState<boolean | null>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  async function copy() {
    const worked = await writeClipboard(text);
    setCopied(worked);
    if (worked) {
      window.setTimeout(() => setCopied(null), 2000);
    } else if (textRef.current !== null) {
      // Without clipboard access (an insecure origin) the text is selected, for the keyboard.
      window.getSelection()?.selectAllChildren(textRef.current);
    }
  }
  return (
    <div className="code-well">
      {os === undefined ? null : <span className="code-well__os">{os}</span>}
      <span ref={textRef} className="code-well__text" title={text}>
        {text}
      </span>
      <Button
        variant="ghost"
        size="small"
        className="code-well__copy"
        aria-label={t("access.copyLabel", { text })}
        onClick={() => void copy()}
      >
        <Icon
          name={copied === null ? "copy" : copied ? "check" : "alert"}
          play={copied === true}
        />
        <span className="code-well__copy-text" aria-live="polite">
          {t(
            copied === null ? "access.copy" : copied ? "access.copied" : "access.copyRefused",
          )}
        </span>
      </Button>
    </div>
  );
}
