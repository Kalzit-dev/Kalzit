---
lead: "Eine Aktion, die über dem Text schwebt, zu dem sie gehört, etwa „Zum Ende“ in einem langen Chat. Sie verschwindet von selbst, wenn sie nicht mehr gebraucht wird."
since: "0.9.2"
example: floating-action
accessibility:
  - term: "Name"
    text: "Die Worte darauf sind ihr Name; sie dürfen wechseln, während sie sichtbar ist („Neue Antwort“)."
  - term: "Fokus"
    text: "Verschwindet sie, während der Fokus der Tastatur auf ihr liegt, geht er zu `focusAfter` und ist nicht verloren. Nach einem Klick oder Tippen wird der Fokus nicht verschoben."
  - term: "Zustand"
    text: "Mit `visible={false}` ist sie nicht da: nichts zu sehen, zu erreichen oder vorzulesen."
rules:
  - do:
      code: '<FloatingAction label="Zum Ende" visible={scrolledUp} focusAfter={field} … />'
      text: "Eine Aktion, die nur zählt, solange der Text gescrollt ist."
    dont:
      code: '<FloatingAction label="Neues Dashboard" visible … />'
      text: "Die Hauptaktion der Seite. Sie gehört in die Titelzeile."
related:
  - file: Page
    note: "Aktionen der ganzen Seite, in ihrer Titelzeile"
  - file: Toaster
    note: "eine Meldung, dass etwas passiert ist"
---
