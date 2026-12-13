---
lead: "An error stands where it belongs, in plain words, with the next step."
rule: "At the field when the error belongs to a field. As a FormAlert when it belongs to none. As a Notice when it concerns the page. As a toast when an action in the background fails. Always in plain words and with the next step."
components: [Field, FormAlert, Notice, Toaster]
sections:
  - id: places
    title: "Four places"
    example: pattern-errors
    text: "The Notice concerns the whole page and offers to try again. The field’s error says what to enter. The FormAlert holds what belongs to no field. The button in the background shows its failure as a toast."
    code: |
      <Notice tone="danger" actions={<Button onClick={retry}>Try again</Button>}>…</Notice>
      <Field label="Port" error="Enter a number from 1 to 65535."><Input … /></Field>
      <FormAlert>{saveError}</FormAlert>
      showToast({ message: "Refreshing failed: …", error: true });
  - id: words
    title: "Plain words"
    text: "Say what happened and what to do next. No codes or stack traces in the text; red only where Kalzit shows it itself: at the field with the error and its text."
---
