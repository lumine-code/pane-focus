const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("pane-focus soft-wrap resizing", () => {
  let controller, pane, editor, component, embedded;

  beforeEach(async (t) => {
    lumine.config.set("core.destroyEmptyPanes", false);
    const workspaceElement = lumine.workspace.getElement();
    workspaceElement.style.width = "960px";
    workspaceElement.style.height = "640px";
    globalThis.attachToDOM(workspaceElement);
    const editorWindow = lumine.workspace.getMainWindow();
    const container = editorWindow.getEditorContainer();
    const left = container.getActivePane();
    pane = left.splitRight({ activate: false });
    pane.splitRight({ activate: false });
    editor = lumine.workspace.buildTextEditor();
    editor.setText("words that wrap as the pane changes width ".repeat(50));
    editor.setSoftWrapped(true);
    pane.activateItem(editor);
    pane.activate();
    const mainModule = (await lumine.packages.activatePackage("pane-focus")).mainModule;
    controller = mainModule.controllers.get(editorWindow);
    const center = container.getElement();
    center.style.setProperty("--pane-focus-duration", "1000ms");
    center.style.setProperty("--pane-focus-easing", "linear");
    const matchMedia = window.matchMedia.bind(window);
    t.mock.method(window, "matchMedia", (query) =>
      query === "(prefers-reduced-motion: reduce)" ? { matches: false } : matchMedia(query),
    );
    component = editor.getElement().getComponent();
    await waitForFrames(
      () => component.hasInitialMeasurements && editor.getEditorWidthInChars() > 0,
      { description: "the soft-wrapped editor to settle at its original pane width" },
    );
    editor.update({ softWrapDebounceInterval: 1000 });
    embedded = document.createElement("iframe");
    Object.assign(embedded.style, {
      position: "absolute",
      width: "10px",
      height: "10px",
      pointerEvents: "auto",
    });
    pane.getElement().appendChild(embedded);
  });

  afterEach(async () => {
    if (lumine.packages.isPackageActive("pane-focus")) {
      await lumine.packages.deactivatePackage("pane-focus");
    }
    embedded?.remove();
  });

  function seek(progress) {
    const animation = controller.animation;
    animation.pause();
    animation.currentTime = Number(animation.effect.getTiming().duration) * progress;
    // Deliver the same real DOM size change the editor's ResizeObserver sees.
    component.didResize();
  }

  async function finish() {
    const animation = controller.animation;
    const finished = animation.finished;
    animation.finish();
    await finished;
    await Promise.resolve();
  }

  it("defers wrapping during the animation and flushes the final width when it ends", async () => {
    const sourceWidth = editor.getEditorWidthInChars();
    const sourceLines = editor.getScreenLineCount();
    controller.enter();

    seek(0.35);
    assert.equal(editor.getEditorWidthInChars(), sourceWidth);
    assert.equal(editor.getScreenLineCount(), sourceLines);
    assert.equal(window.getComputedStyle(embedded).pointerEvents, "auto");
    seek(0.75);
    assert.equal(editor.getEditorWidthInChars(), sourceWidth);
    await finish();

    const focusedWidth = editor.getEditorWidthInChars();
    assert.ok(focusedWidth > sourceWidth);
    assert.ok(editor.getScreenLineCount() < sourceLines);

    controller.exit({ animate: true });
    seek(0.5);
    assert.equal(editor.getEditorWidthInChars(), focusedWidth);
    await finish();

    assert.ok(Math.round(Math.abs(editor.getEditorWidthInChars() - sourceWidth) * 100) <= 5);
    assert.equal(editor.getScreenLineCount(), sourceLines);
  });

  it("rewraps intermediate animation widths when the configured interval is zero", () => {
    editor.update({ softWrapDebounceInterval: 0 });
    const sourceWidth = editor.getEditorWidthInChars();
    const sourceLines = editor.getScreenLineCount();
    controller.enter();

    seek(0.5);

    assert.ok(editor.getEditorWidthInChars() > sourceWidth);
    assert.ok(editor.getScreenLineCount() < sourceLines);
  });

  it("keeps wrapping deferred across reversals and releases it after forced restoration", () => {
    const sourceWidth = editor.getEditorWidthInChars();
    controller.enter();
    seek(0.6);
    assert.equal(editor.getEditorWidthInChars(), sourceWidth);

    controller.toggle();
    seek(0.4);
    assert.equal(editor.getEditorWidthInChars(), sourceWidth);
    controller.toggle();
    seek(0.2);
    assert.equal(editor.getEditorWidthInChars(), sourceWidth);

    controller.exit();
    assert.ok(Math.round(Math.abs(editor.getEditorWidthInChars() - sourceWidth) * 100) <= 5);
    pane.setFlexScale(2);
    component.didResize();
    assert.ok(editor.getEditorWidthInChars() > sourceWidth);
  });

  it("does not leave ordinary resizing deferred when a pane cannot be presented", (t) => {
    const sourceWidth = editor.getEditorWidthInChars();
    t.mock.method(controller.container, "presentPane", () => {
      throw new Error("Presentation interrupted");
    });

    assert.throws(
      () => controller.enter(),
      (error) => error instanceof Error && error.message === "Presentation interrupted",
    );
    pane.setFlexScale(2);
    component.didResize();

    assert.ok(editor.getEditorWidthInChars() > sourceWidth);
  });
});
