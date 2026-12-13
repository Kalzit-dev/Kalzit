---
lead: "Ein Dialog hat ein Schließen, das X in seiner Titelzeile. Im Fuß stehen nur echte Aktionen."
rule: "Jeder Dialog hat ein Schließen: das X in der Titelzeile. Im Fuß stehen nur echte Aktionen. Vor Endgültigem fragt ein ConfirmDialog; der Fokus steht auf Abbrechen. Esc schließt nur die oberste Ebene und behält, was du getippt hast."
components: [Dialog, FormDialog, ConfirmDialog]
sections:
  - id: close
    title: "Ein Schließen"
    example: dialog
    text: "Das X in der Titelzeile schließt den Dialog. Abbrechen und die Aktion stehen im Fuß; ein zweiter Schließen-Button dort nicht."
    code: |
      <Dialog open={open} title="Dashboard umbenennen" onClose={close} footer={
        <>
          <Button onClick={close}>Abbrechen</Button>
          <Button variant="primary" onClick={rename}>Umbenennen</Button>
        </>
      }>
        <Field label="Name"><Input defaultValue="Zustand der Dienste" /></Field>
      </Dialog>
  - id: confirm
    title: "Vor Endgültigem"
    example: pattern-confirm
    text: "Ein ConfirmDialog sagt, was verloren geht. Der Fokus steht zuerst auf Abbrechen, so löscht die Eingabetaste nie aus Versehen."
    code: |
      <ConfirmDialog open={open} title="Dashboard löschen?" confirmLabel="Löschen"
        onConfirm={remove} onCancel={close}>
        „Zustand der Dienste“ und seine Panels werden gelöscht. Das lässt sich nicht rückgängig machen.
      </ConfirmDialog>
  - id: escape
    title: "Esc und Zurück"
    text: "Esc schließt nur die oberste Ebene: zuerst ein offenes Menü, dann den Dialog. Esc und Zurück behalten, was du in einem Dialog getippt hast, und sagen es; Abbrechen verwirft es."
---
