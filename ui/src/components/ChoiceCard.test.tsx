import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { ChoiceCard, PictureTile } from "./ChoiceCard";
import { RadioGroup } from "./Radio";

type Kind = "oidc" | "saml" | "ldap";

function Kinds({ onConfirm }: { onConfirm?: (kind: Kind) => void }) {
  const [kind, setKind] = useState<Kind>("oidc");
  return (
    <RadioGroup label="Kind" value={kind} onChange={setKind}>
      <ChoiceCard
        value="oidc"
        label="OpenID"
        note="recommended"
        description="For most services"
        mark="OI"
        onConfirm={() => onConfirm?.("oidc")}
      />
      <ChoiceCard
        value="saml"
        label="SAML"
        mark="SA"
        onConfirm={() => onConfirm?.("saml")}
      />
      <ChoiceCard value="ldap" label="LDAP" disabled onConfirm={() => onConfirm?.("ldap")} />
    </RadioGroup>
  );
}

const radio = (name: string) => screen.getByRole<HTMLInputElement>("radio", { name });

describe("ChoiceCard", () => {
  it("is a radio named by label and note, described by its sentence", () => {
    render(<Kinds />);
    expect(screen.getByRole("radiogroup", { name: "Kind" })).toBeTruthy();
    const oidc = radio("OpenID · recommended");
    expect(oidc.checked).toBe(true);
    const description = document.getElementById(oidc.getAttribute("aria-describedby") ?? "");
    expect(description?.textContent).toBe("For most services");
    expect(radio("SAML").hasAttribute("aria-describedby")).toBe(false);
  });

  it("is chosen with a click on the card and with the arrow keys, never while off", async () => {
    const user = userEvent.setup();
    render(<Kinds />);
    await user.click(screen.getByText("SAML"));
    expect(radio("SAML").checked).toBe(true);
    await user.keyboard("{ArrowUp}");
    expect(radio("OpenID · recommended").checked).toBe(true);
    expect(document.activeElement).toBe(radio("OpenID · recommended"));
    await user.click(screen.getByText("LDAP"));
    expect(radio("LDAP").checked).toBe(false);
  });

  it("chooses and confirms with a double click", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<Kinds onConfirm={onConfirm} />);
    await user.dblClick(screen.getByText("SAML"));
    expect(radio("SAML").checked).toBe(true);
    expect(onConfirm.mock.calls).toEqual([["saml"]]);
    await user.dblClick(screen.getByText("LDAP"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("stands only in a group", () => {
    const silent = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => render(<ChoiceCard value="oidc" label="OpenID" />)).toThrow(/RadioGroup/);
    silent.mockRestore();
  });
});

describe("PictureTile", () => {
  it("is a radio named by its name alone; the picture is not read out", async () => {
    const onChange = vi.fn();
    render(
      <RadioGroup label="Variant" value="paper" onChange={onChange}>
        <PictureTile value="paper" label="Paper" hint="Warm" picture={<i>drawn</i>} />
        <PictureTile value="slate" label="Slate" picture={<i />} />
      </RadioGroup>,
    );
    expect(radio("Paper").checked).toBe(true);
    const hint = document.getElementById(radio("Paper").getAttribute("aria-describedby") ?? "");
    expect(hint?.textContent).toBe("Warm");
    expect(screen.getByText("drawn").closest("[aria-hidden]")).toBeTruthy();
    await userEvent.click(radio("Slate"));
    expect(onChange).toHaveBeenCalledWith("slate");
  });
});
