import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { codeParts, WHOLE_MAX } from "./codeBreaks";

function pieces(text: string) {
  const { container } = render(<code>{codeParts(text)}</code>);
  return {
    text: container.textContent,
    whole: [...container.querySelectorAll(".no-break")].map((node) => node.textContent),
    breaks: container.querySelectorAll("wbr").length,
  };
}

describe("code broken where a reader expects it", () => {
  it("keeps a file name with a hyphen whole", () => {
    expect(pieces("setup-token.txt")).toEqual({
      text: "setup-token.txt",
      whole: ["setup-token.txt"],
      breaks: 0,
    });
  });

  it("breaks a path only after its separators", () => {
    expect(pieces("/usr/lib/systemd/system/kalzit.service")).toEqual({
      text: "/usr/lib/systemd/system/kalzit.service",
      whole: ["/", "usr/", "lib/", "systemd/", "system/", "kalzit.service"],
      breaks: 5,
    });
    expect(pieces("C:\\ProgramData\\Kalzit\\data\\setup-token.txt").whole).toEqual([
      "C:\\",
      "ProgramData\\",
      "Kalzit\\",
      "data\\",
      "setup-token.txt",
    ]);
  });

  it("keeps the scheme of an address whole", () => {
    expect(pieces("https://wiki.intranet.example.com").whole).toEqual([
      "https://",
      "wiki.intranet.example.com",
    ]);
  });

  it("breaks a list after its commas and at spaces", () => {
    expect(pieces("authorization, content-type, x-request-id")).toEqual({
      text: "authorization, content-type, x-request-id",
      whole: ["authorization,", "content-type,", "x-request-id"],
      breaks: 2,
    });
  });

  it("leaves a piece longer than a line free to break", () => {
    const long = "a".repeat(WHOLE_MAX + 1);
    expect(pieces(`${long}/b`)).toEqual({ text: `${long}/b`, whole: ["b"], breaks: 0 });
  });
});
