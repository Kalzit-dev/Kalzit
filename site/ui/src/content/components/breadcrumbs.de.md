---
lead: "Wo die Seite liegt: eine Spur aus Links bis zur aktuellen Seite, die zuletzt genannt wird. Die eigene Überschrift der Seite bleibt ihre h1."
example: breadcrumbs
accessibility:
  - term: "Landmarke"
    text: "Ein `nav` mit eigenem Namen, damit es unter den Landmarken der Seite zu finden ist."
  - term: "Aktuelle Seite"
    text: "Das letzte Glied ist kein Link und trägt `aria-current=\"page\"`."
  - term: "In der App"
    text: "In der Oberfläche der App steht die Spur im Kopf des Inhalts, gleich nach dem Button der Seitenleiste; sonst bleibt sie, wo sie gezeichnet wird."
rules:
  - do:
      code: '{ label: "Betrieb", link: { to: "/dashboards/f/$uid", params: { uid } } }'
      text: "Jedes Glied über der Seite führt dorthin."
    dont:
      code: '{ label: "Betrieb" }, { label: "Zustand der Dienste" }'
      text: "Glieder ohne Links, die nur die Überschrift wiederholen."
  - do:
      code: 'extra={<StarButton />}'
      text: "Ein Bedienelement, das zum Namen der Seite gehört, etwa der Stern."
    dont:
      code: 'extra={<><Button>Bearbeiten</Button><Button>Teilen</Button></>}'
      text: "Die Aktionen der Seite in der Spur: Sie gehören in ihren Kopf."
related:
  - file: Tabs
    note: "Ansichten und Seiten nebeneinander"
  - file: Page
    note: "Überschrift und Aktionen der Seite"
---
