---
lead: "The one way back to the page above: a quiet link with a back mark over the title."
since: "0.9.2"
example: back-link
accessibility:
  - term: "Name"
    text: "Its words name where it leads: “Back to members”, not only “Back”."
  - term: "Role and name"
    text: "A real link with an address, so it opens in a new tab too."
  - term: "Touch"
    text: "On touch it is as high as a target must be."
rules:
  - do:
      code: '<Page back={<BackLink link={{ to: "/admin/members" }}>Back to members</BackLink>} … />'
      text: "To the page one level up, the one the breadcrumbs name too."
    dont:
      code: '<Button icon="back" onClick={() => history.back()}>Back</Button>'
      text: "A button that goes back in the history, wherever that is."
related:
  - file: Breadcrumbs
    note: "the whole way to the page"
  - file: Page
    note: "takes it as `back`"
---
