---
lead: "Eine Einstellung, die sofort gilt: links ihr Name und was sie tut, rechts ihr Bedienelement, darunter, was gerade gilt."
since: "0.9.2"
example: setting-row
accessibility:
  - term: "Name"
    text: "Das Label der Zeile benennt das Bedienelement, Hilfe und Zustand beschreiben es."
  - term: "Ansage"
    text: "„Wird gespeichert…“ und „Gespeichert“ werden ruhig angesagt. Gib vorher `state={null}`, damit der Platz für den Text schon da ist."
  - term: "Fehler"
    text: "`error` kennzeichnet das Bedienelement als ungültig. Mit `inEffect` sagt die Zeile, welcher Wert noch gilt."
  - term: "Telefon"
    text: "Ein Bedienelement mit `width` rückt unter den Text; ein Schalter bleibt daneben."
rules:
  - do:
      code: 'state={{ kind: "changed", defaultText: "30 Tage", onReset: reset }}'
      text: "Der Zustand in Worten, mit einem Weg zurück."
    dont:
      code: '<Badge>Geändert</Badge> <Switch … />'
      text: "Ein Badge neben dem Bedienelement für etwas, das die Zeile schon sagt."
related:
  - file: FormCard
    note: "Einstellungen, die voneinander abhängen, mit einem Speichern"
  - file: FileValuesCard
    note: "Werte, die nur die Datei oder die Umgebung setzt"
  - file: Switch
    note: "das Bedienelement für an und aus"
---

## SettingRows

Zeilen ohne Karte, wo schon ein Rahmen da ist, etwa in einem Dialog oder einem Reiter.

## SettingCard

Die Karte um eine Gruppe von Zeilen, mit Titel, einem Satz für alle und einer leisen Fußnote.
