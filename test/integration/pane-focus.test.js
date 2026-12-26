const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("pane-focus", () => {
  let mainModule, mainWindow, container, workspaceElement;

  beforeEach(async () => {
    workspaceElement = lumine.workspace.getElement();
    globalThis.attachToDOM(workspaceElement);
    mainWindow = lumine.workspace.getMainWindow();
    container = mainWindow.getEditorContainer();
    mainModule = (await lumine.packages.activatePackage("pane-focus")).mainModule;
  });

  afterEach(async () => {
    if (lumine.packages.isPackageActive("pane-focus")) {
      await lumine.packages.deactivatePackage("pane-focus");
    }
    await lumine.workspace.discardEditorWindows();
  });

  function controllerFor(editorWindow = mainWindow) {
    return mainModule.controllers.get(editorWindow);
  }

  function createColumns(localContainer = container) {
    const left = localContainer.getActivePane();
    const middle = left.splitRight({ activate: false });
    const right = middle.splitRight({ activate: false });
    const panes = [left, middle, right];
    const editors = panes.map((pane, index) => {
      const editor = lumine.workspace.buildTextEditor();
      editor.setText(`Column ${index + 1}`);
      pane.activateItem(editor);
      pane.setFlexScale(index + 1);
      return editor;
    });
    middle.activate();
    return { panes, editors, middle };
  }

  async function waitForExit(localContainer = container) {
    await waitForFrames(() => !localContainer.getElement().classList.contains("pane-focus"), {
      description: "pane focus presentation to finish restoring",
    });
  }

  function createDockItem(location) {
    const element = document.createElement("div");
    element.textContent = "Dock panel";
    element.tabIndex = -1;
    return {
      getElement: () => element,
      getTitle: () => "Dock panel",
      getAllowedLocations: () => [location],
    };
  }

  it("enlarges the existing pane without changing its layout, items or editor views", async () => {
    const { panes, editors, middle } = createColumns();
    const root = container.getRoot();
    const children = root.getChildren();
    const scales = panes.map((pane) => pane.getFlexScale());
    const paneElements = panes.map((pane) => pane.getElement());
    const editorElements = editors.map((editor) => editor.getElement());
    const originalParent = middle.getElement().parentElement;

    lumine.commands.dispatch(workspaceElement, "pane:toggle-focus");

    assert.equal(controllerFor().pane, middle);
    assert.equal(container.getElement().classList.contains("pane-focus"), true);
    assert.equal(middle.getElement().classList.contains("pane-focus-pane"), true);
    assert.equal(container.getRoot(), root);
    assert.deepEqual(root.getChildren(), children);
    assert.deepEqual(
      panes.map((pane) => pane.getFlexScale()),
      scales,
    );
    assert.deepEqual(
      panes.map((pane) => pane.getItems()),
      editors.map((editor) => [editor]),
    );
    for (const [index, pane] of panes.entries()) {
      assert.equal(pane.getElement(), paneElements[index]);
      assert.equal(editors[index].getElement(), editorElements[index]);
      assert.equal(editorElements[index].isConnected, true);
    }

    editors[1].insertText(" edited while focused");
    lumine.commands.dispatch(workspaceElement, "pane:toggle-focus");
    await waitForExit();

    assert.equal(controllerFor().pane, null);
    assert.equal(middle.getElement().parentElement, originalParent);
    assert.equal(container.getRoot(), root);
    assert.deepEqual(root.getChildren(), children);
    assert.deepEqual(
      panes.map((pane) => pane.getFlexScale()),
      scales,
    );
    assert.deepEqual(
      panes.map((pane) => pane.getItems()),
      editors.map((editor) => [editor]),
    );
    assert.ok(editors[1].getText().includes("edited while focused"));
    assert.equal(middle.getElement().classList.contains("pane-focus-pane"), false);
    assert.equal(container.getElement().querySelector(".pane-focus-backdrop"), null);
  });

  it("preserves both axes and their proportions in a nested layout", () => {
    const { middle } = createColumns();
    const lower = middle.splitDown({ activate: false });
    lower.activateItem(lumine.workspace.buildTextEditor());
    middle.activate();
    const root = container.getRoot();
    const nestedAxis = middle.getParent();
    nestedAxis.setFlexScale(1.7);
    middle.setFlexScale(0.4);
    lower.setFlexScale(1.6);
    const rootChildren = root.getChildren();
    const nestedChildren = nestedAxis.getChildren();
    const originalParent = middle.getElement().parentElement;

    controllerFor().enter();
    controllerFor().exit();

    assert.equal(container.getRoot(), root);
    assert.deepEqual(root.getChildren(), rootChildren);
    assert.deepEqual(nestedAxis.getChildren(), nestedChildren);
    assert.equal(nestedAxis.getFlexScale(), 1.7);
    assert.equal(middle.getFlexScale(), 0.4);
    assert.equal(lower.getFlexScale(), 1.6);
    assert.equal(middle.getElement().parentElement, originalParent);
  });

  it("consumes the backdrop click while restoring the focused pane", async (t) => {
    const { middle } = createColumns();
    controllerFor().enter();
    const backdrop = container.getElement().querySelector(".pane-focus-backdrop");
    const underlyingClick = t.mock.fn();
    workspaceElement.addEventListener("click", underlyingClick);
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    try {
      backdrop.dispatchEvent(click);
      await waitForExit();
      assert.equal(click.defaultPrevented, true);
      assert.equal(underlyingClick.mock.callCount(), 0);
      assert.equal(controllerFor().pane, null);
      assert.equal(container.getActivePane(), middle);
    } finally {
      workspaceElement.removeEventListener("click", underlyingClick);
    }
  });

  it("keeps focus mode when switching tabs inside the same pane", () => {
    const { middle } = createColumns();
    const secondEditor = lumine.workspace.buildTextEditor();
    middle.addItem(secondEditor);
    controllerFor().enter();

    middle.activateItem(secondEditor);

    assert.equal(controllerFor().pane, middle);
    assert.equal(middle.getActiveItem(), secondEditor);
    assert.equal(middle.getElement().classList.contains("pane-focus-pane"), true);
  });

  it("restores the layout when another center pane is explicitly activated", async () => {
    const { panes } = createColumns();
    controllerFor().enter();

    panes[0].activate();
    await waitForExit();

    assert.equal(controllerFor().pane, null);
    assert.equal(container.getActivePane(), panes[0]);
    assert.deepEqual(container.getPanes(), panes);
  });

  it("retains focus mode and dock visibility while the user works in a dock", () => {
    const { middle } = createColumns();
    const dock = lumine.workspace.getBottomDock();
    const dockItem = createDockItem("bottom");
    dock.getActivePane().activateItem(dockItem);
    dock.show();
    middle.activate();
    controllerFor().enter();

    dock.activate();

    assert.equal(controllerFor().pane, middle);
    assert.equal(dock.isVisible(), true);
    assert.equal(dock.getActivePaneItem(), dockItem);
    assert.equal(lumine.workspace.getActivePaneContainer(), dock);
  });

  it("navigates directly between the enlarged pane and its visible dock", async () => {
    workspaceElement.style.width = "1000px";
    workspaceElement.style.height = "600px";
    const { middle } = createColumns();
    const dock = lumine.workspace.getLeftDock();
    const dockItem = createDockItem("left");
    dock.getActivePane().activateItem(dockItem);
    dock.show();
    middle.activate();
    controllerFor().enter();
    await waitForFrames(() => dock.getActivePane().getElement().getBoundingClientRect().width > 0, {
      description: "visible dock to receive its layout",
    });

    lumine.commands.dispatch(middle.getElement(), "window:focus-pane-left");
    assert.equal(lumine.workspace.getActivePaneContainer(), dock);
    assert.equal(controllerFor().pane, middle);

    lumine.commands.dispatch(dockItem.getElement(), "window:focus-pane-right");
    assert.equal(lumine.workspace.getActivePane(), middle);
    assert.equal(controllerFor().pane, middle);

    dock.hide();
    lumine.commands.dispatch(middle.getElement(), "window:focus-pane-left");
    assert.equal(lumine.workspace.getActivePane(), middle);
    assert.equal(controllerFor().pane, middle);
  });

  it("restores the real pane and removes its presentation when deactivated", async () => {
    const { middle } = createColumns();
    const paneElement = middle.getElement();
    const originalParent = paneElement.parentElement;
    const retiredController = controllerFor();
    retiredController.enter();

    await lumine.packages.deactivatePackage("pane-focus");

    assert.equal(retiredController.pane, null);
    assert.equal(paneElement.parentElement, originalParent);
    assert.equal(paneElement.classList.contains("pane-focus-pane"), false);
    assert.equal(container.getElement().classList.contains("pane-focus"), false);
    assert.equal(container.getElement().querySelector(".pane-focus-backdrop"), null);
    lumine.commands.dispatch(workspaceElement, "pane:toggle-focus");
    assert.equal(container.getElement().classList.contains("pane-focus"), false);

    mainModule = (await lumine.packages.activatePackage("pane-focus")).mainModule;
    assert.notEqual(controllerFor(), retiredController);
    controllerFor().enter();
    assert.equal(controllerFor().pane, middle);
  });

  it("focuses the pane named by the dispatch target even when another pane is active", () => {
    const { panes, middle } = createColumns();
    assert.equal(container.getActivePane(), middle);

    lumine.commands.dispatch(panes[0].getActiveItem().getElement(), "pane:toggle-focus");

    assert.equal(controllerFor().pane, panes[0]);
    assert.equal(container.getActivePane(), panes[0]);
  });

  it("offers Focus Pane immediately after Detach Pane only on center pane surfaces", async () => {
    const { panes, editors, middle } = createColumns();
    const tabs = (await lumine.packages.activatePackage("tabs")).mainModule;
    const coreMenus = lumine.contextMenu.loadPlatformItems();
    const emptyPane = middle.splitDown({ activate: false });
    const bar = tabs.tabBarViews.get(middle);
    const tab = bar.tabForItem(editors[1]).element;
    const emptySurface = emptyPane.getElement().querySelector(".item-views");
    const dock = lumine.workspace.getBottomDock();
    dock.getActivePane().activateItem(createDockItem("bottom"));
    const dockBar = tabs.tabBarViews.get(dock.getActivePane());
    const rowsFor = (target) => lumine.contextMenu.templateForElement(target);
    const focusRowFor = (target) =>
      rowsFor(target).find((row) => row.command === "pane:toggle-focus");
    try {
      for (const target of [tab, bar.element, emptySurface]) {
        const rows = rowsFor(target);
        const focusIndex = rows.findIndex((row) => row.command === "pane:toggle-focus");
        const detachIndex = rows.findIndex((row) => row.command === "pane:detach");
        assert.ok(detachIndex >= 0);
        assert.equal(focusIndex, detachIndex + 1);
        assert.equal(rows[focusIndex].label, "Focus Pane");
        assert.equal(rows[focusIndex].type, undefined);
        assert.equal(rows[focusIndex].checked, undefined);
        assert.equal(lumine.commands.getCommandState("pane:toggle-focus", { target }), null);
      }
      assert.equal(focusRowFor(editors[1].getElement()), undefined);
      assert.equal(focusRowFor(dockBar.element), undefined);

      middle.activate();
      controllerFor().enter();

      assert.equal(lumine.commands.getCommandState("pane:toggle-focus", { target: tab }), null);
      assert.equal(
        lumine.commands.getCommandState("pane:toggle-focus", {
          target: tabs.tabBarViews.get(panes[0]).element,
        }),
        null,
      );
      assert.equal(focusRowFor(tab).type, undefined);
      assert.equal(focusRowFor(tab).checked, undefined);
    } finally {
      coreMenus.dispose();
    }
  });

  it("keeps commands local to their presentation window", async () => {
    const mainLayout = createColumns();
    const extraWindow = await lumine.workspace.openEditorWindow({ show: false });
    const extraContainer = extraWindow.getEditorContainer();
    const extraLayout = createColumns(extraContainer);
    lumine.commands.dispatch(mainWindow.getElement(), "pane:toggle-focus");
    assert.equal(controllerFor().pane, mainLayout.middle);
    assert.equal(controllerFor(extraWindow).pane, null);

    lumine.commands.dispatch(extraWindow.getElement(), "pane:toggle-focus");
    assert.equal(controllerFor().pane, mainLayout.middle);
    assert.equal(controllerFor(extraWindow).pane, extraLayout.middle);

    lumine.commands.dispatch(extraWindow.getElement(), "pane:toggle-focus");
    await waitForExit(extraContainer);
    assert.equal(controllerFor().pane, mainLayout.middle);
    assert.equal(controllerFor(extraWindow).pane, null);
  });
});
