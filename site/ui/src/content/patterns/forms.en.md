---
lead: "Settings apply at once, and you can undo them. A Save button exists only where fields are checked together."
rule: "Settings apply at once, with Undo. A Save exists only for fields that depend on each other and need a connection test. Errors stand at the field."
components: [Field, Switch, Button, FormAlert, Toaster]
sections:
  - id: instant
    title: "Apply at once, with Undo"
    example: pattern-instant
    text: "For a switch, a choice or a field you leave. The toast says what changed and offers Undo. There is no Save button."
    code: |
      <Switch aria-labelledby={labelId} checked={tips} onChange={() => {
        setTips(!tips);
        showToast({ message: "Tips are on.", undo: () => setTips(tips) });
      }} />
  - id: save
    title: "One Save"
    example: pattern-save
    text: "For fields that depend on each other and need a connection test (SMTP, OIDC, LDAP). One Save, one clear error per field."
    code: |
      <Field label="SMTP server" error="The server rejected the sign-in.">
        <Input value={host} onChange={…} />
      </Field>
      <Button onClick={test}>Test connection</Button>
      <Button variant="primary" onClick={save}>Save</Button>
table:
  id: which
  title: "Which one when"
  head: ["Question", "At once", "Save"]
  rows:
    - ["Does the value depend on other fields?", "no", "yes"]
    - ["Does it need a test against another system?", "no", "yes"]
    - ["Can you take it back with one click?", "yes", "not needed"]
---
