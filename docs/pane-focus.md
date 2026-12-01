# pane-focus

Toggle focus mode for the active center pane of a specific editor window.

|             |                               |
| ----------- | ----------------------------- |
| Version     | `1.0.0`                       |
| Provided by | `providePaneFocus()`          |
| Consumed by | `consumePaneFocus(paneFocus)` |
| Owner       | `pane-focus`                  |

## Registration

Declare `"pane-focus": { "versions": { "^1.0.0": "consumePaneFocus" } }` in `consumedServices`. Release references to the service when the consumer's disposable is disposed.

## Contract

```ts
interface PaneFocus {
  canToggle(window: EditorWindow): boolean;
  toggle(window: EditorWindow): void;
}
```

Both methods operate synchronously on the active center pane of the supplied window. `canToggle` checks whether the window has a live center pane that can be presented. `toggle` enlarges that pane or restores the split layout if the pane is already enlarged. When `canToggle` returns `false`, `toggle` has no effect.

## Minimal example

```js
const { Disposable } = require("lumine");

function bindFocusButton(button, editorWindow, paneFocus) {
  const toggle = () => paneFocus.toggle(editorWindow);
  button.addEventListener("click", toggle);
  return new Disposable(() => button.removeEventListener("click", toggle));
}
```

Return the binding's disposable from the service consumer to detach the listener when the provider is removed.

## Versioning

`1.0.0` exposes the active center pane toggle for a supplied editor window.
