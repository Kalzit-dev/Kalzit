# Drawing graphs: what holds the page

Profile of 2026-12-27 for FR-93 (and GT-14): a graph held the page for up to 3 s after its answer
had arrived. Measured with `ui/e2e/bench/graph-draw.bench.ts` on GitHub's `ubuntu-latest`, where
Chromium draws WebGL in software (SwiftShader). Every number is a median of 5 fresh pages, with the
smallest and largest in brackets; all branches ran one after another on the same machine, and the
code before ran a second time at the end, with the same result.

```
cd ui && npx playwright test -c e2e/bench.config.ts graph-draw.bench.ts
KALZIT_BENCH_PROFILE=1 npx playwright test -c e2e/bench.config.ts graph-draw.bench.ts
```

## Where the time goes

A Chromium trace of the first drawing of 20,000 nodes and 60,000 edges: the page's thread was busy
for 45.2 s. For 42.4 s of them (94 %) it waited for the graphics process
(`CommandBufferProxyImpl::WaitForGetOffset`), which spent the same 42.4 s in the WebGL commands;
the page's own scripts took 2.4 s (5 %). For a refreshed result it was 21.8 s of 24.7 s (88 %).
The trace was recorded once, by a script that is not kept in the repository; the benchmark above
does not print this split.

So one drawing holds the page for as long as the graphics take, and the page is held once per
drawing. What can be saved in the browser is the number of drawings, the renderers built and the
times the renderer reads the whole graph again. On a computer with a graphics card the wait should
be far shorter and the scripts weigh more; that was not measured.

The scripts of that first drawing, with what they called: Sigma's `render` 854 ms, in it
`processData` 504 ms (`processEdges` 310, `processNodes` 178) and `refreshState` 265 ms; its
`refresh` 391 ms; adding the edges 376 ms; React 441 ms; building the renderer 225 ms.

## Causes and fixes

| Id | Cause | Status |
|---|---|---|
| GD-1 | One new result asked for up to six drawings, one per changed property | fixed, 0.9.0 |
| GD-2 | A refreshed result with the same nodes and edges built a new renderer and compiled its shaders again | fixed, 0.9.0 |
| GD-3 | The pointer coming to rest on a node, and the start and end of every movement, made the renderer evaluate every node and edge | fixed, 0.9.0 |
| GD-4 | Large graphs add their edges in chunks and were drawn once per chunk | fixed, 0.9.0 |
| GD-6 | Saving a panel as a picture made the renderer read every node and edge again before it drew | fixed, 0.9.0 |
| GD-5 | A single drawing of a very large graph still holds the page without a graphics card: Sigma sends all edges in one frame | not fixed, moved to a later release than 0.9.0 (decided 2026-12-28): needs drawing in slices or a canvas in a worker; the default grouping avoids it |

## Before and after

Longest single task, in ms (a click waits about as long):

| Graph | Step | Before | After |
|---|---|---|---|
| 150 nodes, 300 edges | first result | 809 (612-811) | 811 (633-813) |
| | refreshed result | 1236 (1232-1244) | 64 (63-65) |
| | sized and coloured by a number | 1223 (1215-1307) | 67 (66-68) |
| | select a node | 106 (105-141) | 63 (55-68) |
| 2,000 nodes, 6,000 edges | first result | 1213 (1187-1237) | 1117 (1111-1142) |
| | refreshed result | 2101 (2075-2115) | 488 (486-491) |
| | sized and coloured by a number | 2121 (2097-2133) | 486 (482-492) |
| | select a node | 985 (969-991) | 566 (564-567) |
| | move the picture | 477 (475-482) | 476 (470-477) |
| 20,000 nodes, 60,000 edges | first result | 11016 (10872-11085) | 10975 (10870-11030) |
| | refreshed result | 4995 (4957-5019) | 4559 (4520-4606) |
| | sized and coloured by a number | 5138 (5102-5176) | 4506 (4470-4531) |
| | select a node | 8956 (8915-9105) | 4522 (4520-4543) |
| | move the picture | 4445 (4428-4478) | 4436 (4421-4483) |

Time the page was held in all (each task beyond 50 ms), in ms, for the largest graph: first result
37474 to 18280, refreshed result 24644 to 9708, sized and coloured 24965 to 9661, select 14160 to
9567, move 21290 to 19657.

Time in scripts while the picture is moved, in ms: 172 (166-177) to 42 (38-42) with 2,000 nodes,
1730 (1676-1746) to 122 (120-136) with 20,000.

Time until the first picture of a first result, in ms: 1229 (1169-1232) to 1233 (1197-1239),
1717 (1696-1745) to 1628 (1625-1645) and 2697 (2653-2717) to 2654 (2560-2767): not faster.

The panel draws at most 2,000 nodes one by one by default and groups larger graphs; the largest
size above needs grouping switched off and the node limit raised.

The pictures were compared pixel by pixel with those of the code before, for all three sizes after
each step, once and by a script that is not kept in the repository: 8 of 9 are equal; in the ninth one pixel of a label differs by 1 of 255 (GD-2).

## Saving a panel as a picture (GT-14)

Measured on 2026-12-28 in the same way, the code before twice. Longest single task, in ms:

| Graph | Before | Before, again | After |
|---|---|---|---|
| 150 nodes, 300 edges | 376 (366-381) | 372 (366-375) | 369 (364-388) |
| 2,000 nodes, 6,000 edges | 810 (795-909) | 788 (782-799) | 747 (739-753) |
| 20,000 nodes, 60,000 edges | 5285 (5269-5303) | 5352 (5316-5466) | 4703 (4672-4761) |

Nothing is gained for the small graph. What is left there is the copy of the panel's elements with
their computed styles (`copyStyle` in `ui/src/panels/image.ts` and the style reads it makes), for
the large one the graphics (`toDataURL` waits for them, GD-5). Both are the same for every panel
or need the work of GD-5, so they stay.

`Response.text` in GT-14 is no cause of its own: the browser names a long frame after the promise
that started it, and an answer is read with `response.text()` (`ui/src/api/client.ts`), so what
React and the renderer do with it runs under that name. That is the refreshed and the first result
above (GD-1, GD-2, GD-4). This follows from the code; the frames were not recorded again.
