# Proposal: one side column that can hide

**Not decided and not built.** Discussion: [#46](https://github.com/MichaelMorami/multiview-streamer/issues/46).

There are two ways to keep a page at the side: the stats panel (#40) and a full-height column (#42).
The panel already hides, comes back over the streams, stays open and can be resized. With hiding off
it looks the same as a column. This proposal joins the two: a column with a **Hide** switch.

|                                                  | Stats panel | Column | Joined |
| ------------------------------------------------ | ----------- | ------ | ------ |
| Can hide, like the Dock                          | yes         | no     | yes    |
| Can stay open beside the streams                 | yes         | yes    | yes    |
| Side                                             | right       | both   | both   |
| Several pages stacked                            | no          | yes    | yes    |
| On every screen, silent, not counted as a stream | yes         | no     | yes    |

## How it acts

The pictures come from an interactive drawing with invented matches, not from the app. It shows one
screen only.

**Hide off.** The column keeps its own space and the streams fit beside it. The switch appears when
the pointer is over the column.

![Four matches, with a stats page and a scores page stacked in a column at the right](hiding-column/hide-off.png)

**Hide on, pointer elsewhere.** The column slides away and the streams get the whole window. A thin
line at the edge shows that it is there.

![The four matches use the whole window, with a green line at the right edge](hiding-column/hidden.png)

**Hide on, pointer at the edge.** The column comes back over the streams, which do not move. It
leaves again shortly after the pointer does.

![The column lies over the right part of the matches](hiding-column/out.png)

- The switch belongs to the column, so pages stacked in it hide together.
- Dragging the column's inner edge changes its width in both states.

## To decide

Is one feature simpler to use than two? Until that is decided, both stay as they are.
