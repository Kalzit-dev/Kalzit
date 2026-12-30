---
lead: "A dialog has one Close, the X in its title line. Its footer holds only real actions."
rule: "Every dialog has one Close: the X in the title line. The footer holds only real actions. Before something final a ConfirmDialog asks; the focus is on Cancel. Escape closes only the topmost layer and keeps what you typed."
components: [Dialog, FormDialog, ConfirmDialog]
sections:
  - id: close
    title: "One Close"
    example: dialog
    text: "The X in the title line closes the dialog. Cancel and the action stand in the footer; a second Close button there does not."
    code: |
      <Dialog open={open} title="Rename dashboard" onClose={close} footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" onClick={rename}>Rename</Button>
        </>
      }>
        <Field label="Name"><Input defaultValue="Service health" /></Field>
      </Dialog>
  - id: confirm
    title: "Before something final"
    example: pattern-confirm
    text: "A ConfirmDialog says what will be lost. The focus starts on Cancel, so Enter never deletes by accident."
    code: |
      <ConfirmDialog open={open} title="Delete dashboard?" confirmLabel="Delete"
        onConfirm={remove} onCancel={close}>
        “Service health” and its panels are deleted. This cannot be undone.
      </ConfirmDialog>
  - id: escape
    title: "Escape and Back"
    text: "Escape closes only the topmost layer: an open menu first, then the dialog. Escape and Back keep what you typed in a dialog and say so; Cancel discards it."
---
