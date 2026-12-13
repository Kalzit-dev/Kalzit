import { Skeleton } from "../../../../ui/src/components/Skeleton";
import type { ExampleProps } from "./types";

/** The page Skeleton: a loading area that marks itself busy, with placeholders in its shape. */
export default function SkeletonExample({ values }: ExampleProps) {
  return (
    <div aria-busy="true">
      <Skeleton variant={values.variant === "panel" ? "panel" : "lines"} />
    </div>
  );
}
