import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { useMenuButton } from "../shell/useMenuButton";
import { Menu, MenuItem } from "./Menu";
import { MenuAnchor, MenuTrigger } from "./MenuAnchor";

function Harness({ onRename = () => undefined }: { onRename?: () => void }) {
  const menu = useMenuButton();
  return (
    <>
      <MenuAnchor ref={menu.anchorRef} className="place">
        <MenuTrigger menu={menu} className="card" title="Acme">
          Workspace
        </MenuTrigger>
        {menu.open ? (
          <Menu
            ref={menu.menuRef}
            id={menu.menuId}
            label="Workspace menu"
            onKeyDown={menu.onMenuKeyDown}
          >
            <MenuItem
              label="Rename"
              onSelect={() => {
                menu.closeMenu(true);
                onRename();
              }}
            />
            <MenuItem label="Leave" onSelect={() => undefined} />
          </Menu>
        ) : null}
      </MenuAnchor>
      <p>outside</p>
    </>
  );
}

const trigger = () => screen.getByRole("button", { name: "Workspace" });
const item = (name: string) => screen.getByRole("menuitem", { name });

describe("MenuAnchor and MenuTrigger", () => {
  it("brings only the classes of the place", () => {
    render(<Harness />);
    expect(trigger().className).toBe("card");
    expect(trigger().getAttribute("title")).toBe("Acme");
    expect(trigger().getAttribute("type")).toBe("button");
    expect(trigger().parentElement?.className).toBe("menu-anchor place");
  });

  it("says whether the menu is open and opens and closes it by click", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(trigger().getAttribute("aria-haspopup")).toBe("menu");
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    expect(trigger().hasAttribute("aria-controls")).toBe(false);
    await user.click(trigger());
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    expect(trigger().getAttribute("aria-controls")).toBe(screen.getByRole("menu").id);
    expect(document.activeElement).toBe(item("Rename"));
    await user.click(trigger());
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens with the arrow keys on the first and the last item and closes like every menu", async () => {
    const user = userEvent.setup();
    const onRename = vi.fn();
    render(<Harness onRename={onRename} />);
    trigger().focus();
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(item("Rename"));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger());
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(item("Leave"));
    await user.keyboard("{Home}{Enter}");
    expect(onRename).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(trigger());
    await user.keyboard("{Enter}");
    await user.keyboard("{Tab}");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes on a press outside its box, and can be a span", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(trigger());
    await user.click(screen.getByText("outside"));
    expect(screen.queryByRole("menu")).toBeNull();
    render(
      <MenuAnchor as="span">
        <span>inside</span>
      </MenuAnchor>,
    );
    expect(screen.getByText("inside").parentElement?.tagName).toBe("SPAN");
  });
});
