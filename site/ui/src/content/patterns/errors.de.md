---
lead: "Ein Fehler steht dort, wo er hingehört, in einfachen Worten und mit dem nächsten Schritt."
rule: "Am Feld, wenn der Fehler zu einem Feld gehört. Als FormAlert, wenn er zu keinem gehört. Als Notice, wenn er die Seite betrifft. Als Toast, wenn eine Aktion im Hintergrund scheitert. Immer in einfachen Worten und mit dem nächsten Schritt."
components: [Field, FormAlert, Notice, Toaster]
sections:
  - id: places
    title: "Vier Orte"
    example: pattern-errors
    text: "Die Notice betrifft die ganze Seite und bietet einen neuen Versuch an. Der Fehler am Feld sagt, was du eingeben sollst. Der FormAlert hält, was zu keinem Feld gehört. Der Button im Hintergrund zeigt sein Scheitern als Toast."
    code: |
      <Notice tone="danger" actions={<Button onClick={retry}>Noch einmal versuchen</Button>}>…</Notice>
      <Field label="Port" error="Gib eine Zahl von 1 bis 65535 ein."><Input … /></Field>
      <FormAlert>{saveError}</FormAlert>
      showToast({ message: "Aktualisieren ist gescheitert: …", error: true });
  - id: words
    title: "Einfache Worte"
    text: "Sage, was passiert ist und was als Nächstes zu tun ist. Keine Codes oder Stacktraces im Text; Rot nur, wo Kalzit es selbst zeigt: am Feld mit Fehler und an seinem Text."
---
