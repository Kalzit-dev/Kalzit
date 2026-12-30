import { BackLink } from "../components/BackLink";
import { Button } from "../components/Button";
import { PageHeader } from "../components/PageHeader";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * The sixth part of the gallery: what the pages of the administration and the account are built
 * from. A group of its own, so the pictures of the other groups stay as they are.
 */

const none = () => undefined;

export function Settings() {
  const g = useGalleryText();
  return (
    <Group id="kit-settings" title={g("kitGallery.settings")}>
      <Case name="PageHeader: lead with a handbook link, menu, main action">
        <div className="kit-gallery__fill kit-gallery__page">
          <PageHeader
            title={g("kitGallery.members")}
            lead={g("kitGallery.membersLead")}
            help={<a href="#kit-settings">{g("kitGallery.inTheHandbook")}</a>}
            menu={[
              { key: "export", label: g("kitGallery.export"), icon: "download", onSelect: none },
              { key: "copy", label: g("kitGallery.copyLink"), icon: "copy", onSelect: none },
            ]}
            action={<Button variant="primary">{g("kitGallery.invite")}</Button>}
          />
        </div>
      </Case>
      <Case name="PageHeader: BackLink over the title, no action">
        <div className="kit-gallery__fill kit-gallery__page">
          <PageHeader
            back={<BackLink link={{ to: "/" }}>{g("kitGallery.members")}</BackLink>}
            title={g("kitGallery.ada")}
            lead={g("kitGallery.membersLead")}
          />
        </div>
      </Case>
    </Group>
  );
}
