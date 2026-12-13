---
lead: "Where the page lies: a trail of links up to the current page, which is named last. The page’s own heading stays its h1."
example: breadcrumbs
accessibility:
  - term: "Landmark"
    text: "A `nav` with its own name, so it can be found among the page’s landmarks."
  - term: "Current page"
    text: "The last crumb is no link and carries `aria-current=\"page\"`."
  - term: "In the app"
    text: "Inside the app shell the trail sits in the content header, right after the sidebar button; elsewhere it stays where it is rendered."
rules:
  - do:
      code: '{ label: "Operations", link: { to: "/dashboards/f/$uid", params: { uid } } }'
      text: "Every crumb above the page leads there."
    dont:
      code: '{ label: "Operations" }, { label: "Service health" }'
      text: "Crumbs without links, which only repeat the heading."
  - do:
      code: 'extra={<StarButton />}'
      text: "One control that belongs to the page’s name, such as the star."
    dont:
      code: 'extra={<><Button>Edit</Button><Button>Share</Button></>}'
      text: "The page’s actions in the trail: they belong in its header."
related:
  - file: Tabs
    note: "views and pages side by side"
  - file: Page
    note: "the page’s heading and actions"
---
