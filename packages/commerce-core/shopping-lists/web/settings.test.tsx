import { act } from "react";
import { createRoot } from "react-dom/client";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { ShoppingListAction } from "./action-contract";
import { ShoppingListSettings } from "./settings";

const refresh = vi.hoisted(() => vi.fn<() => void>());
// oxlint-disable-next-line anti-slop/no-module-mocking, vitest/prefer-import-in-mock -- The router exists only inside a running application, and the stub has the two methods used here.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn<(href: string) => void>(), refresh }),
}));

describe("Shopping list settings", () => {
  let root: ReturnType<typeof createRoot> | undefined;
  beforeAll(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
  afterEach(() => {
    act(() => root?.unmount());
    document.body.replaceChildren();
    vi.clearAllMocks();
  });

  afterAll(() => vi.unstubAllGlobals());

  it("saves a name from its labeled dialog and returns to the list", async () => {
    const action = vi.fn<ShoppingListAction>(
      async () =>
        await Promise.resolve({
          _tag: "Success",
          success: { locale: "en-US" },
        })
    );
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() =>
      root?.render(
        <ShoppingListSettings
          action={action}
          fields={{ id: "list" }}
          name="Weekly"
          labels={{
            cancel: "Cancel",
            confirmDelete: "Delete list",
            delete: "Delete",
            deleteDescription: "Delete this list",
            name: "List name",
            pendingLabel: "Saving",
            refreshLabel: "Refresh",
            rename: "Rename",
            renameDescription: "Change the list name",
            save: "Save",
            savedLabel: "Saved",
          }}
        />
      )
    );
    const trigger = container.querySelector("button");
    if (!trigger) {
      throw new Error("Expected the rename control");
    }
    act(() => {
      trigger.click();
    });
    const dialog = document.querySelector('[role="dialog"]');
    const input = dialog?.querySelector<HTMLInputElement>('input[name="name"]');
    const label = dialog?.querySelector("label");
    expect(input?.value).toBe("Weekly");
    expect(label?.htmlFor).toBe(input?.id);
    const form = dialog?.querySelector("form");
    if (!form || !input) {
      throw new Error("Expected the name form");
    }
    input.value = "Monthly";
    act(() => {
      form.requestSubmit();
    });
    await vi.waitFor(() => {
      expect(document.querySelector('[role="dialog"]')).toBeNull();
    });
    expect(action.mock.calls[0]?.[0].get("name")).toBe("Monthly");
    expect(refresh).toHaveBeenCalledOnce();
  });
});
