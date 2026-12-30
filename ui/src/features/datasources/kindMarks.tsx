import { SourceMark } from "../../components/SourceMark";
import { hasMessage, type MessageKey, type Translate } from "../../i18n/i18n";
import "./datasources.css";

export { KIND_LOGOS, kindLogos, LOGO_PATHS, type LogoName } from "../../components/SourceMark";
export {
  isPluginKind,
  KIND_FAMILIES,
  type KindFamily,
  kindFamily,
  kindMonogram,
} from "./kindFamilies";

/** The one-line summary of a kind for the picker, when this UI has one. */
export function kindSummary(t: Translate, kind: string): string | null {
  const key = `datasources.kinds.${kind}.summary`;
  return hasMessage(key) ? t(key as MessageKey) : null;
}

/** The kit's `SourceMark` by the names of this area; new code takes `SourceMark` itself. */
export function KindMark({
  kind,
  small = false,
  name,
}: {
  kind: string;
  small?: boolean;
  /** A plugin kind's name: its letters stand in the tile, where a built-in kind has its logo. */
  name?: string | undefined;
}) {
  return <SourceMark type={kind} size={small ? "small" : "medium"} name={name} />;
}

/** A kind's mark and its name, as a list shows it. */
export function KindLabel({ kind, name }: { kind: string; name: string }) {
  return (
    <span className="kind-label">
      <KindMark kind={kind} small name={name} />
      <span>{name}</span>
    </span>
  );
}
