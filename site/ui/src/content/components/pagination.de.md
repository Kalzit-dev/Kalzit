---
lead: "Seite für Seite durch eine lange Liste: die vorige und die nächste Seite als leise Icon-Buttons um die Angabe, wo die Liste steht."
example: pagination
accessibility:
  - term: "Landmarke"
    text: "Ein `nav`, benannt durch `label`, etwa „Audit-Log“, damit sich mehrere auf einer Seite unterscheiden lassen."
  - term: "Position"
    text: "Wo die Liste steht, ist eine höfliche Live-Region: Sie wird angesagt, wenn sie sich ändert."
  - term: "Enden"
    text: "Auf der ersten oder letzten Seite und während eine Seite lädt, ist ein Button mit `aria-disabled` markiert, nicht deaktiviert: Der gerade gedrückte Button behält den Fokus."
  - term: "Unbekannte Anzahl"
    text: "Ohne `pageCount` zeigt sie nur die Seite, und `hasNext` sagt, ob weitere folgen."
rules:
  - do:
      code: '<Pagination … label="Audit-Log" />'
      text: "Ein Name, der sagt, was geblättert wird."
    dont:
      code: '<Pagination … />  <Pagination … />'
      text: "Zwei Listen auf einer Seite, deren Blättern gleich klingt."
related:
  - file: List
    note: "die Zeilen, durch die sie blättert"
  - file: Table
    note: "die Tabelle, durch die sie blättert"
---
