import type { SiteText } from "./en";

/**
 * Die Texte der Seite auf Deutsch (Board UiSite, Rahmen 13), mit „du“ und nach docs/glossary.md:
 * Darstellung für Theme, Versionshinweise, Imperativ ohne -e bei starken Verben (Nimm, Sieh).
 */
export const de: SiteText = {
  meta: {
    htmlLang: "de",
    siteName: "Kalzit UI",
    skipLink: "Zum Inhalt",
    homeTitle: "Kalzit UI: das Kit, aus dem Kalzit gebaut ist",
    homeDescription:
      "Jede Komponente des Kits von Kalzit mit Live-Beispiel, Code und Props, dazu die Regeln, nach denen wir sie einsetzen.",
  },
  nav: {
    label: "Hauptnavigation",
    gettingStarted: "Erste Schritte",
    foundations: "Grundlagen",
    components: "Komponenten",
    patterns: "Muster",
    accessibility: "Barrierefreiheit",
    changes: "Änderungen",
    search: "Suchen",
    theme: "Darstellung",
    language: "Sprache",
    languageName: "English",
    languageShort: "EN",
    github: "GitHub",
    website: "kalzit.dev",
    menu: "Menü",
    sections: "Bereiche",
    onThisPage: "Auf dieser Seite",
    previous: "Zurück",
    next: "Weiter",
    external: "(öffnet eine andere Seite)",
  },
  theme: {
    lightGroup: "Hell",
    darkGroup: "Dunkel",
    light: "Hell",
    paper: "Papier",
    calcite: "Kalzit",
    dark: "Dunkel",
    graphite: "Graphit",
    night: "Nacht",
    contrast: "Hoher Kontrast",
    system: "System",
  },
  home: {
    eyebrow: "Das Kit von Kalzit",
    title: "Die Teile, aus denen Kalzit gebaut ist.",
    lead: "Jede Komponente mit Live-Beispiel, Code und Props. Dazu die Regeln, nach denen wir sie einsetzen. Die Beispiele sind die echten Komponenten aus dem Repository.",
    browse: "Komponenten ansehen",
    start: "Erste Schritte",
    cards: {
      actions: { title: "Aktionen", text: "Button, IconButton und ToolbarMenu." },
      choices: {
        title: "Auswahl",
        text: "Switch, SegmentedControl und Tag. Gewähltes bekommt eine ruhige Fläche, keinen farbigen Rahmen.",
      },
      themes: { title: "Darstellungen", text: "Jedes Beispiel in jeder Darstellung von Kalzit." },
      tokens: {
        title: "Tokens",
        text: "Farben, Abstände, Schrift und Bewegung. Die Werte kommen direkt aus tokens.css.",
      },
      keyboard: {
        title: "Tastatur",
        text: "Jede Komponente bringt ihre Tasten mit. Den Fokus siehst du nur, wenn du mit der Tastatur arbeitest.",
      },
      patterns: {
        title: "Muster",
        text: "Sofort anwenden oder speichern. Ein Schließen je Dialog. Aktionen im Seitenkopf.",
        link: "Muster ansehen",
      },
    },
    caption: "Die Beispiele in den Karten sind echte Komponenten, hier in der Darstellung {theme}.",
  },
  internalKit:
    "Internes Kit. Die Komponenten liegen im Repository von Kalzit unter ui/src/components (AGPL-3.0). Ein npm-Paket gibt es noch nicht; @kalzit/ui ist für Meilenstein M9 geplant. Bis dahin zeigt diese Seite, wie Kalzit gebaut ist. Sie ist keine Installationsanleitung.",
  gettingStarted: {
    title: "Erste Schritte",
    description: "Was das Kit ist, wo es steht und die Regeln für jeden Bildschirm.",
    lead: "Kalzit hat ein Kit. Eine fremde Komponentenbibliothek gibt es daneben nicht.",
    statusTitle: "Stand",
    status:
      "Noch kein Paket. Das Kit ist ein Ordner im Repository von Kalzit. Bis M9 gibt es kein npm install, keine Versionszusage und keine stabile Schnittstelle. Namen und Props können sich mit jeder Version von Kalzit ändern. Was sich geändert hat, steht unter Änderungen.",
    audienceTitle: "Für wen diese Seite ist",
    audience:
      "Für alle, die an Kalzit mitbauen. Und für alle, die sehen wollen, wie Kalzit gebaut ist.",
    rulesTitle: "Regeln für jeden Bildschirm",
    addingTitle: "Eine Komponente hinzufügen",
    addingLead:
      "Die Schritte aus dem Leitfaden. Neu ist der letzte: Jede exportierte Komponente braucht hier ihre Seite. Fehlt eine, nennt der Build sie.",
    source: "Aus dem Leitfaden des Kits, ui/src/components/README.md.",
  },
  components: {
    title: "Komponenten",
    description: "Jede Komponente des Kits von Kalzit, nach Gruppen.",
    lead: "Eine Seite je Komponentendatei. Teile einer Datei wie LinkButton oder TableRow sind Abschnitte ihrer Seite.",
    counts: "{pages} Seiten für {components} Komponenten, beim Build gezählt.",
    noPageYet: "Seite folgt",
  },
  unreleased: "ab {version}, noch nicht veröffentlicht",
  footer: {
    builtFrom: "Stand: main",
    noTracking: "Keine Cookies, keine Zählung",
    legalNotice: "Impressum",
    privacy: "Datenschutz",
    fontLicenses: "Lizenzen der Schriften:",
  },
  notFound: {
    title: "Diese Seite gibt es nicht.",
    text: "Suche nach der Komponente oder sieh in der Übersicht nach.",
    overview: "Übersicht der Komponenten",
  },
  example: {
    noScript: "Das Live-Beispiel braucht JavaScript. Code und Props kannst du trotzdem lesen.",
    failed: "Das Beispiel konnte nicht geladen werden.",
    reload: "Neu laden",
  },
};
