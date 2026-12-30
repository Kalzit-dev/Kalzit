---
lead: "A message in the page: a tinted fill with an icon, never a colored frame or a bar. Info, a warning to heed, or a danger."
example: notice
accessibility:
  - term: "Tone"
    text: "Each tone has its own icon (info, triangle, octagon), and the words carry the meaning: the tint is never the only sign."
  - term: "Live region"
    text: "A Notice is no live region by itself. A message that appears while the page is open goes into a region that already exists (`FormAlert`, a wrapper with `role=\"status\"`), or passes `role` when it is mounted with the page."
  - term: "Actions"
    text: "Buttons at the end, such as Undo or Dismiss; they wrap under the text where the notice is narrow."
rules:
  - do:
      code: '<Notice tone="warning">The certificate of this source is not checked.</Notice>'
      text: "Something to heed that still works: warning."
    dont:
      code: '<Notice tone="danger">The certificate of this source is not checked.</Notice>'
      text: "Danger for something that is not an error: it wears out the signal."
related:
  - file: FormAlert
    note: "a form’s problem, announced"
  - file: Toaster
    note: "a short message after an action"
  - file: Badge
    note: "a state in a row"
---
