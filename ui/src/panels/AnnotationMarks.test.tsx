import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { AnnotationMarks } from "./AnnotationMarks";
import { copyForImage } from "./image";

it("leaves what is shown on screen only out of the panel's picture", () => {
  const mark = { time: 20, timeEnd: 40, tags: [] };
  const { container } = render(
    <AnnotationMarks
      annotations={{
        marks: [
          { ...mark, key: "a1", text: "Release" },
          { ...mark, key: "comment:span", text: "Time of a comment", screenOnly: true },
        ],
        onOpen: () => {},
      }}
      plot={{ left: 0, width: 100 }}
      from={0}
      to={100}
    />,
  );
  expect(container.querySelectorAll(".ann")).toHaveLength(2);
  const copy = copyForImage(container) as HTMLElement;
  expect(copy.querySelectorAll(".ann")).toHaveLength(1);
  expect(copy.querySelector(".ann__handle")?.getAttribute("title")).toBe("Release");
});
