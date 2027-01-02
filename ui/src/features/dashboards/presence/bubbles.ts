/**
 * How many avatars stand in the dashboard's head, by the width of its row in pixels: five in a
 * window from about 1500 px beside the sidebar, three below, and one where even the words of the
 * buttons have given way (board Together092, frame 6).
 */
export function bubblesFor(rowWidth: number): number {
  if (rowWidth >= 1240) {
    return 5;
  }
  return rowWidth >= 840 ? 3 : 1;
}
