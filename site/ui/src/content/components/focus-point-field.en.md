---
lead: "The point of a picture that stays visible however the picture is cropped, such as the background of the sign-in page."
since: "0.9.2"
example: focus-point-field
accessibility:
  - term: "Keyboard"
    text: "The picture is one tab stop: the arrow keys move the point by 5 percent. The two number fields after it take any whole percentage."
  - term: "Name"
    text: "`areaLabel` names the picture as a control and says where the point is and how to move it."
  - term: "Off"
    text: "With `disabled` the picture stays a tab stop and is read as unavailable; the number fields are off."
rules:
  - do:
      code: '<FocusPointField src={picture} value={point} … />'
      text: "Where the same picture is cropped differently on a phone and on a wide screen."
    dont:
      code: '<img onClick={…} />'
      text: "A picture that only a mouse can use."
related:
  - file: Slider
    note: "one number"
  - file: FileDrop
    note: "choosing the picture"
---
