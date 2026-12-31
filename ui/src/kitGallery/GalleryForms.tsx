import { useState } from "react";
import { Button } from "../components/Button";
import { Checkbox } from "../components/Checkbox";
import { DisclosureSection } from "../components/Disclosure";
import { Field, FieldHint, FieldPart, Input } from "../components/Field";
import { FigureTile, FigureTiles } from "../components/FigureTile";
import { Form, FormActions } from "../components/Form";
import { Notice } from "../components/Notice";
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
  const [section, setSection] = useState<"alpha" | "beta" | null>("beta");
  const [pane, setPane] = useState<"production" | "checkout" | null>("checkout");
  const [sheet, setSheet] = useState<"gamma" | "dataSources" | null>("dataSources");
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
      <Case name="FieldHint: in a line of text">
        <output>
          {g("kitGallery.rows1200")} <FieldHint as="span">{g("kitGallery.typesHint")}</FieldHint>
        </output>
      </Case>
      <Case name="Checkbox: error">
        <Checkbox
          label={g("kitGallery.tableHint")}
          description={g("kitGallery.theFileIsSaved")}
          error={g("kitGallery.chooseOne")}
        />
      </Case>
      <Case name="Notice: success; Select: mono">
        <Notice tone="success">{g("kitGallery.theFileIsSaved")}</Notice>
        <Select mono aria-label={g("kitGallery.name")} value="host" onChange={none}>
          <option value="host">{g("kitGallery.host01")}</option>
        </Select>
      </Case>
      <Case name="DisclosureSection: closed with a summary, open">
        <div className="kit-gallery__fill">
          {(["alpha", "beta"] as const).map((part) => (
            <DisclosureSection
              key={part}
              title={g(`kitGallery.${part}`)}
              summary={<Tag mono>{g("kitGallery.host01")}</Tag>}
              open={section === part}
              onToggle={(open) => setSection(open ? part : null)}
            >
              <Field label={g("kitGallery.name")}>
                <Input defaultValue={g("kitGallery.production")} />
              </Field>
            </DisclosureSection>
          ))}
        </div>
      </Case>
      <Case name="DisclosureSection: small, in a narrow pane">
        <div className="kit-gallery__fill">
          {(["production", "checkout"] as const).map((part) => (
            <DisclosureSection
              key={part}
              size="small"
              title={g(`kitGallery.${part}`)}
              summary={
                <span className="truncate" title={g("kitGallery.host01")}>
                  {g("kitGallery.host01")}
                </span>
              }
              open={pane === part}
              onToggle={(open) => setPane(open ? part : null)}
            >
              <Field label={g("kitGallery.name")}>
                <Input defaultValue={g("kitGallery.production")} />
              </Field>
            </DisclosureSection>
          ))}
        </div>
      </Case>
      <Case name="DisclosureSection: dense, its summary stays while it is open">
        <div className="kit-gallery__fill">
          {(["gamma", "dataSources"] as const).map((part) => (
            <DisclosureSection
              key={part}
              size="dense"
              title={g(`kitGallery.${part}`)}
              summary={g("kitGallery.host01")}
              summaryStays
              open={sheet === part}
              onToggle={(open) => setSheet(open ? part : null)}
            >
              <Field label={g("kitGallery.name")}>
                <Input defaultValue={g("kitGallery.production")} />
              </Field>
            </DisclosureSection>
          ))}
        </div>
      </Case>
      <Case name="FigureTile: as a filter, on and off">
        <div className="kit-gallery__fill">
          <FigureTiles>
            <FigureTile label={g("kitGallery.alpha")} value={12} onPress={none} pressed />
            <FigureTile label={g("kitGallery.beta")} value={3} onPress={none} pressed={false} />
          </FigureTiles>
        </div>
      </Case>
    </Group>
  );
}
