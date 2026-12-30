---
lead: "Placeholders in the shape of content that is still loading: neutral bars with a quiet shimmer, still when motion is reduced."
example: skeleton
accessibility:
  - term: "Busy"
    text: "The loading container marks itself `aria-busy`. The bars are hidden from assistive technology, and a hidden word says what they stand for."
  - term: "No live region"
    text: "A dashboard shows one per panel; a status region in each would announce loading again and again."
  - term: "Motion"
    text: "The shimmer stops when the system asks for reduced motion."
rules:
  - do:
      code: '<div aria-busy={loading}>{loading ? <Skeleton variant="panel" /> : chart}</div>'
      text: "The shape of what comes, where it comes."
    dont:
      code: '{loading ? <Skeleton /> : null}'
      text: "Placeholders in a container that does not say it is busy."
related:
  - file: Progress
    note: "how far a long task has come"
  - file: EmptyState
    note: "loaded, but nothing there"
---
