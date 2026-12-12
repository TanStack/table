---
'@tanstack/table-core': patch
---

End a column resize when its `mouseup` was missed. Dragging a resize handle installs `mousemove` and `mouseup` listeners on the document, and a release that never reaches the page — switching tabs, taking a screenshot, any focus steal — left those listeners attached with the dragged column still active, so the handle followed the pointer with no button held. The next `mousemove` whose primary button bit is clear ends the gesture and commits the last position observed while the left button was held, matching what the touch path already does on `touchcancel`.

Resizing is a primary-button gesture: a middle- or right-button `mousedown` no longer starts a drag, and a non-primary press that arrives while a left-button resize is active is ignored rather than starting a second gesture with its own listeners. This also covers a missed left `mouseup` when another button is still held (`buttons: 2` for right, `4` for middle), which previously left the resize attached.
