import { useState } from "react";
import { Button } from "../components/Button";
import { Field, FieldPart, Input } from "../components/Field";
import { Form, FormActions } from "../components/Form";
import { Radio, RadioGroup } from "../components/Radio";
import { Select } from "../components/Select";
import { Tag } from "../components/Tag";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * The fifth part of the gallery: the plain form, a choice in words and a field of two controls.
 * A group of its own, so the pictures of the other groups stay as they are.
 */

const none = () => undefined;

export function Forms() {
  const g = useGalleryText();
  const [format, setFormat] = useState<"table" | "picture">("table");
  const [length, setLength] = useState<"one" | "range">("range");
  const [language, setLanguage] = useState<"alpha" | "beta">("alpha");
  return (
    <Group id="kit-forms" title={g("kitGallery.forms")}>
      <Case name="Form, FormActions">
        <div className="kit-gallery__fill">
          <Form onSubmit={none}>
            <Field label={g("kitGallery.name")}>
              <Input defaultValue={g("kitGallery.production")} />
            </Field>
            <Field label={g("kitGallery.nodeType")} hint={g("kitGallery.typesHint")}>
              <Select value="alpha" onChange={none}>
                <option value="alpha">{g("kitGallery.alpha")}</option>
              </Select>
              <FieldPart label={g("kitGallery.addAnother")}>
                <Select value="" onChange={none}>
                  <option value="" hidden>
                    {g("kitGallery.addAnother")}
                  </option>
                  <option value="beta">{g("kitGallery.beta")}</option>
                </Select>
              </FieldPart>
            </Field>
            <FormActions>
              <Button type="submit" variant="primary">
                {g("kitGallery.save")}
              </Button>
            </FormActions>
          </Form>
        </div>
      </Case>
      <Case name="RadioGroup: description, detail, disabled, hint">
        <RadioGroup
          label={g("kitGallery.exportAs")}
          value={format}
          onChange={setFormat}
          hint={g("kitGallery.theFileIsSaved")}
        >
          <Radio
            value="table"
            label={g("kitGallery.table")}
            description={g("kitGallery.tableHint")}
            detail={g("kitGallery.rows1200")}
          />
          <Radio
            value="picture"
            label={g("kitGallery.picture")}
            description={g("kitGallery.pictureHint")}
          />
          <Radio
            value="tree"
            label={g("kitGallery.list")}
            detail={g("kitGallery.notForGraphs")}
            disabled
          />
        </RadioGroup>
      </Case>
      <Case name="RadioGroup: error, a field between, row with hint and error">
        <RadioGroup
          label={g("kitGallery.kind")}
          value={null}
          onChange={none}
          error={g("kitGallery.chooseOne")}
        >
          <Radio value="alpha" label={g("kitGallery.alpha")} />
          <Radio value="beta" label={g("kitGallery.beta")} />
        </RadioGroup>
        <RadioGroup label={g("kitGallery.pathLength")} value={length} onChange={setLength}>
          <Radio value="one" label={g("kitGallery.oneStep")} />
          <Radio value="range" label={g("kitGallery.upTo")} />
          <Input aria-label={g("kitGallery.upTo")} inputMode="numeric" defaultValue="3" />
        </RadioGroup>
        <RadioGroup
          label={g("kitGallery.language")}
          value={language}
          onChange={setLanguage}
          layout="row"
          hint={g("kitGallery.theFileIsSaved")}
          error={g("kitGallery.chooseOne")}
        >
          <Radio value="alpha" label={g("kitGallery.alpha")} />
          <Radio value="beta" label={g("kitGallery.beta")} />
        </RadioGroup>
      </Case>
      <Case name="Tag: cannot be removed right now">
        <Tag
          onRemove={none}
          removeLabel={g("kitGallery.removeTagTeamOps")}
          removeTitle={g("kitGallery.removeTagTeamOps")}
          removeDisabled
        >
          {g("kitGallery.teamOps")}
        </Tag>
      </Case>
    </Group>
  );
}
