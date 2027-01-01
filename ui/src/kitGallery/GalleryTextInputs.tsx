import { useRef, useState } from "react";
import { Button, LinkButton } from "../components/Button";
import { Field, Input } from "../components/Field";
import { InputWithButton } from "../components/InputWithButton";
import { SkipLink } from "../components/SkipLink";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * The sixth part of the gallery: an input with a button at its end, the muted link and the skip
 * link. A group of its own, so the pictures of the other groups stay as they are.
 */

const none = () => undefined;

export function TextInputs() {
  const g = useGalleryText();
  const [shown, setShown] = useState(false);
  const target = useRef<HTMLDivElement>(null);
  return (
    <Group id="kit-inputs" title={g("kitGallery.textInputs")}>
      <Case name="InputWithButton: off, on, error, disabled">
        <Field label={g("kitGallery.password")}>
          <InputWithButton
            type={shown ? "text" : "password"}
            defaultValue="calcite-calcite"
            autoComplete="off"
            icon={shown ? "eyeOff" : "eye"}
            buttonLabel={g("kitGallery.showPassword")}
            pressed={shown}
            onPress={() => setShown(!shown)}
          />
        </Field>
        <Field label={g("kitGallery.passwordShown")}>
          <InputWithButton
            defaultValue="calcite-calcite"
            icon="eyeOff"
            buttonLabel={g("kitGallery.showPassword")}
            pressed
            onPress={none}
          />
        </Field>
        <Field label={g("kitGallery.newPassword")} error={g("kitGallery.passwordTooShort")}>
          <InputWithButton
            type="password"
            defaultValue="calcite"
            autoComplete="off"
            icon="eye"
            buttonLabel={g("kitGallery.showPassword")}
            pressed={false}
            onPress={none}
          />
        </Field>
        <Field label={g("kitGallery.passwordLocked")}>
          <InputWithButton
            type="password"
            defaultValue="calcite-calcite"
            autoComplete="off"
            disabled
            icon="eye"
            buttonLabel={g("kitGallery.showPassword")}
            pressed={false}
            onPress={none}
          />
        </Field>
      </Case>
      <Case name="Button, LinkButton: link-muted; Field: labelEnd">
        <Button variant="link-muted">{g("kitGallery.useARecoveryCode")}</Button>
        <LinkButton variant="link-muted" href="#kit-inputs">
          {g("kitGallery.forgotPassword")}
        </LinkButton>
        <Field
          label={g("kitGallery.currentPassword")}
          labelEnd={
            <LinkButton variant="link-muted" href="#kit-inputs">
              {g("kitGallery.resetIt")}
            </LinkButton>
          }
        >
          <Input type="password" defaultValue="calcite-calcite" autoComplete="off" />
        </Field>
      </Case>
      <Case name="SkipLink: shown with the keyboard's focus">
        <SkipLink target={target}>{g("kitGallery.skipToTheTarget")}</SkipLink>
        <div ref={target} tabIndex={-1}>
          {g("kitGallery.theTarget")}
        </div>
      </Case>
    </Group>
  );
}
