import { attrs } from "./options";
import type { ExampleSpec } from "./types";

export const AVATAR_NAME = "Mira Okafor";

export const spec: ExampleSpec = {
  height: 88,
  options: [
    {
      id: "size",
      label: { en: "Size", de: "Größe" },
      values: [{ value: "small" }, { value: "medium" }, { value: "large" }],
      default: "medium",
    },
  ],
  imports: { Avatar: ["Avatar"] },
  code: (values) =>
    [
      `<Avatar${attrs({ name: AVATAR_NAME, size: values.size === "medium" ? null : values.size })} />`,
      `<span>${AVATAR_NAME}</span>`,
    ].join("\n"),
};
