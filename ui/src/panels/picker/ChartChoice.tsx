import { type ReactNode, useId, useRef } from "react";
import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { LazyPiece, pieceSource } from "../../components/LazyPiece";
import { useI18n } from "../../i18n/i18n";
import { usePhone } from "../../styles/breakpoints";
import { getPanel, panelName, useExternalPanels } from "../registry";
import type { ChartPickerProps } from "./ChartPicker";
import { GenericPreview } from "./previews";
import "../viz.css";
import "./chartChoice.css";

// The types, their pictures and their texts load when the picker opens, not with the editor.
const PICKER = pieceSource<ChartPickerProps>(() =>
  import("./ChartPicker").then((module) => ({ default: module.ChartPicker })),
);

/**
 * The panel's visualization at the top of the options: its drawing and name with "Change", which
 * opens the chart picker below, or on a phone as a sheet over the whole screen.
 */
export function ChartChoice({
  open,
  onOpen,
  failed,
  ...picker
}: Omit<ChartPickerProps, "onClose" | "phone" | "failed"> & {
  open: boolean;
  onOpen: (open: boolean) => void;
  /** Every query of the panel failed. */
  failed: boolean;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const plugins = useExternalPanels();
  const phone = usePhone();
  const change = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const panel = getPanel(picker.value, plugins);
  const Preview = panel?.Preview ?? GenericPreview;
  const title = t("dashboards.editor.visualization");
  // Fetched as the pointer or the focus reaches the button, so opening rarely waits for it; an
  // import that fails here is tried again, and reported, by the piece itself.
  const fetchAhead = () => {
    if (PICKER.loaded === undefined) PICKER.load().catch(() => undefined);
  };
  const close = () => {
    onOpen(false);
    change.current?.focus();
  };
  const body: ReactNode = open ? (
    <LazyPiece
      source={PICKER}
      props={{ ...picker, failed, phone, onClose: close }}
      pending={
        <p className="loading" role="status">
          {t("common.loading")}
        </p>
      }
      failed={(retry) => (
        <div className="chart-choice__failed">
          <p role="alert">{t("dashboards.editor.pickerFailed")}</p>
          <Button size="small" onClick={retry}>
            {t("common.retry")}
          </Button>
        </div>
      )}
    />
  ) : null;
  return (
    <section className="chart-choice" aria-labelledby={titleId}>
      <h3 className="chart-choice__title" id={titleId}>
        {title}
      </h3>
      <div className="chart-choice__row">
        <span className="chart-choice__picture" aria-hidden="true">
          <Preview />
        </span>
        <span className="chart-choice__name">
          {panel === undefined ? picker.value : panelName(t, panel)}
        </span>
        <Button
          ref={change}
          size="small"
          aria-expanded={open}
          onPointerEnter={fetchAhead}
          onFocus={fetchAhead}
          onClick={() => (open ? close() : onOpen(true))}
        >
          {t(open && !phone ? "dashboards.editor.pickerDone" : "dashboards.editor.pickerChange")}
        </Button>
      </div>
      {body !== null && phone ? (
        // The focus starts on the content, not in the search, which would open the keyboard.
        <Dialog title={title} onClose={close} initialFocus={sheet}>
          <div className="chart-choice__sheet" ref={sheet} tabIndex={-1}>
            {body}
          </div>
        </Dialog>
      ) : (
        body
      )}
    </section>
  );
}
