---
lead: "Einstellungen gelten sofort, und du kannst sie zurücknehmen. Ein Speichern gibt es nur, wo Felder zusammen geprüft werden."
rule: "Einstellungen gelten sofort, mit Rückgängig. Ein Speichern gibt es nur für abhängige Felder mit Verbindungstest. Fehler stehen am Feld."
components: [Field, Switch, Button, FormAlert, Toaster]
sections:
  - id: instant
    title: "Sofort anwenden, mit Rückgängig"
    example: pattern-instant
    text: "Für einen Schalter, eine Auswahl oder ein Feld, das du verlässt. Der Toast sagt, was sich geändert hat, und bietet Rückgängig an. Einen Speichern-Button gibt es nicht."
    code: |
      <Switch aria-labelledby={labelId} checked={tips} onChange={() => {
        setTips(!tips);
        showToast({ message: "Tipps sind an.", undo: () => setTips(tips) });
      }} />
  - id: save
    title: "Ein Speichern"
    example: pattern-save
    text: "Für Felder, die voneinander abhängen und einen Verbindungstest brauchen (SMTP, OIDC, LDAP). Ein Speichern, ein klarer Fehler je Feld."
    code: |
      <Field label="SMTP-Server" error="Der Server hat die Anmeldung abgelehnt.">
        <Input value={host} onChange={…} />
      </Field>
      <Button onClick={test}>Verbindung testen</Button>
      <Button variant="primary" onClick={save}>Speichern</Button>
table:
  id: which
  title: "Wann welches"
  head: ["Frage", "Sofort", "Speichern"]
  rows:
    - ["Hängt der Wert von anderen Feldern ab?", "nein", "ja"]
    - ["Braucht er einen Test gegen ein anderes System?", "nein", "ja"]
    - ["Kannst du ihn mit einem Klick zurücknehmen?", "ja", "nicht nötig"]
---
