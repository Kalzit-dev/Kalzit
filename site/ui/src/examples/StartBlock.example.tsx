import { FitList } from "../../../../ui/src/components/FitList";
import { Row } from "../../../../ui/src/components/List";
import { StartBlock, type StartBlockState } from "../../../../ui/src/components/StartBlock";
import { BLOCK_TEXT } from "./StartBlock.spec";
import type { ExampleProps } from "./types";

const nothing = () => undefined;

function stateOf(
  value: string | undefined,
  text: (typeof BLOCK_TEXT)["en"],
): StartBlockState | undefined {
  switch (value) {
    case "loading":
      return { kind: "loading" };
    case "empty":
      return { kind: "empty", text: text.empty };
    case "error":
      return { kind: "error", text: text.error, onRetry: nothing };
    case "missing":
      return { kind: "missing", onRemove: nothing };
    case "offline":
      return { kind: "offline", time: "10:42" };
    default:
      return undefined;
  }
}

/** The page StartBlock: a block with its content and in each of its states. */
export default function StartBlockExample({ locale, values }: ExampleProps) {
  const text = BLOCK_TEXT[locale];
  return (
    <div style={{ blockSize: "12rem" }}>
      <StartBlock
        title={text.title}
        entries={[{ kind: "action", key: "settings", label: text.settings, onSelect: nothing }]}
        state={stateOf(values.state, text)}
      >
        <FitList>
          {text.rows.map((name) => (
            <Row key={name} title={name} />
          ))}
        </FitList>
      </StartBlock>
    </div>
  );
}
