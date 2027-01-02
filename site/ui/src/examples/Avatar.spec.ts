import { attrs } from "./options";
import type { ExampleSpec } from "./types";

export const AVATAR_NAME = "Mira Okafor";
export const AVATAR_PERSON = "mira";

export const spec: ExampleSpec = {
  height: 136,
  options: [
    {
      id: "size",
      label: { en: "Size", de: "Größe" },
      values: [
        { value: "small" },
        { value: "medium" },
        { value: "large" },
        { value: "xlarge" },
        { value: "profile" },
      ],
      default: "medium",
    },
    {
      id: "state",
      label: { en: "State", de: "Zustand" },
      values: [{ value: "none" }, { value: "editing" }, { value: "idle" }],
      default: "none",
    },
  ],
  imports: { Avatar: ["Avatar"] },
  code: (values) =>
    [
      `<Avatar${attrs({ name: AVATAR_NAME, person: AVATAR_PERSON, size: values.size === "medium" ? null : values.size, editing: values.state === "editing", idle: values.state === "idle" })} />`,
      `<span>${AVATAR_NAME}</span>`,
    ].join("\n"),
};
