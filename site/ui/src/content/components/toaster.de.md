---
lead: "Der eine Platz für kurze Meldungen nach einer Aktion: gespeichert, gelöscht mit Rückgängig, fehlgeschlagen. Die Oberfläche der App hat ihn einmal; alles andere ruft `showToast` aus `lib/toasts` auf."
example: toaster
accessibility:
  - term: "Live-Regionen"
    text: "Beide Regionen bleiben auf der Seite: Bestätigungen gehen in die höfliche, Fehler in die bestimmte. Screenreader sagen nur Änderungen in einer Region an, die schon besteht."
  - term: "Zeit"
    text: "Eine Bestätigung geht von selbst, aber nie, solange Zeiger oder Fokus auf ihr sind oder das Fenster verborgen ist. Ein Fehler bleibt, bis er geschlossen wird."
  - term: "Rückgängig"
    text: "Ein Toast mit Rückgängig hat einen eigenen Platz, damit eine spätere Bestätigung ihn nie verdrängt. F6 erreicht ihn von der Tastatur, und die Region sagt das."
  - term: "Tastatur"
    text: "Esc schließt den Toast, der den Fokus hat."
rules:
  - do:
      code: 'showToast({ message: "Panel gelöscht.", undo: restore });'
      text: "Rückgängig nach einer Änderung, die schon gespeichert ist."
    dont:
      code: 'showToast({ message: "Bist du sicher?" });'
      text: "Eine Frage in einem Toast: Er ist vielleicht weg, bevor sie gelesen ist. Das ist ein `ConfirmDialog`."
  - do:
      code: 'showToast({ message: "Das Dashboard konnte nicht gespeichert werden: Der Server ist nicht erreichbar.", error: true });'
      text: "Ein Fehler, der sagt, was fehlschlug und warum."
    dont:
      code: 'showToast({ message: "Fehler", error: true });'
      text: "Ein Fehler, der nichts sagt."
related:
  - file: Notice
    note: "eine Meldung, die auf der Seite bleibt"
  - file: FormAlert
    note: "das Problem des ganzen Formulars"
---
