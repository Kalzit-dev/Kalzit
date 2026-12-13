---
lead: "The one place for short messages after an action: saved, deleted with Undo, failed. The app shell has it once; anything calls `showToast` from `lib/toasts`."
example: toaster
accessibility:
  - term: "Live regions"
    text: "Both regions stay in the page: confirmations go to the polite one, errors to the assertive one, because screen readers announce only changes in a region that already exists."
  - term: "Time"
    text: "A confirmation leaves on its own, but never while the pointer or the focus is on it or the window is hidden. An error stays until it is dismissed."
  - term: "Undo"
    text: "A toast with Undo has its own slot, so a later confirmation never takes it away. F6 reaches it from the keyboard, and the region says so."
  - term: "Keyboard"
    text: "Escape dismisses the toast that holds the focus."
rules:
  - do:
      code: 'showToast({ message: "Panel deleted.", undo: restore });'
      text: "Undo after a change that is already saved."
    dont:
      code: 'showToast({ message: "Are you sure?" });'
      text: "A question in a toast: it may be gone before it is read. That is a `ConfirmDialog`."
  - do:
      code: 'showToast({ message: "The dashboard could not be saved: the server cannot be reached.", error: true });'
      text: "An error that says what failed and why."
    dont:
      code: 'showToast({ message: "Error", error: true });'
      text: "An error that says nothing."
related:
  - file: Notice
    note: "a message that stays in the page"
  - file: FormAlert
    note: "a form’s own problem"
---
