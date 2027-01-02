import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { Me } from "../api/auth";
import { fetchOwnFile } from "../api/client";
import { Avatar } from "../components/Avatar";
import { Button } from "../components/Button";
import { Card } from "../components/Card";
import type { CropSquare } from "../components/cropSquare";
import { FileButton } from "../components/FileButton";
import { FormAlert } from "../components/FormAlert";
import { Hint } from "../components/Hint";
import { LazyPiece, pieceSource } from "../components/LazyPiece";
import { errorText } from "../features/admin/errors";
import { errorReason, reasonText } from "../features/datasources/reasons";
import { type Translate, useI18n } from "../i18n/i18n";
import { formatLimitBytes } from "../lib/bytes";
import { dateTimeFormat } from "../lib/regionalFormat";
import { zoneOption } from "../lib/timeSettings";
import { showErrorToast, showToast } from "../lib/toasts";
import {
  fetchOwnPicture,
  type OwnPicture,
  type Person,
  pictureUrl,
  removePicture,
  uploadPicture,
} from "./api";
import type { BuiltInPicturesProps } from "./builtIn/BuiltInPictures";
import { renderBuiltIn } from "./builtIn/render";
import type { CropDialogProps } from "./CropDialog";
import { personQuery } from "./people";
import { type ChosenPicture, PICTURE_TYPES, type PictureProblem, readPicture } from "./readPicture";
import "./ownPicture.css";

export const OWN_PICTURE_KEY = ["own-picture"] as const;

const CROP = pieceSource<CropDialogProps>(() =>
  import("./CropDialog").then((module) => ({ default: module.CropDialog })),
);

const BUILT_IN = pieceSource<BuiltInPicturesProps>(() =>
  import("./builtIn/BuiltInPictures").then((module) => ({ default: module.BuiltInPictures })),
);

// Which stored versions are built-in pictures, as far as this visit of the app chose them: a
// stored picture does not say where it came from.
const PICKED = new WeakMap<QueryClient, Map<string, string>>();

function pickedIn(client: QueryClient): Map<string, string> {
  const known = PICKED.get(client) ?? new Map<string, string>();
  PICKED.set(client, known);
  return known;
}

function problemText(
  t: Translate,
  problem: PictureProblem,
  maxBytes: number,
  language: string,
): string {
  switch (problem.reason) {
    case "pictures.too_large":
      return t("people.picture.tooLarge", {
        max: formatLimitBytes(maxBytes, language),
        size: formatLimitBytes(problem.size, language),
      });
    case "pictures.format":
      return t("people.picture.format");
    case "pictures.pixels":
      return t("people.picture.pixels");
    case "pictures.dimensions":
      return t("people.picture.sides");
    case "pictures.unreadable":
      return t("datasources.reason.pictures.unreadable");
  }
}

/** Why the server refused, in its own reason's words where it gives one. */
function failureText(t: Translate, error: unknown): string {
  const reason = errorReason(error);
  return (reason === undefined ? undefined : reasonText(t, reason)) ?? errorText(t, error);
}

/** What the hour's uploads still allow, where a change would use up the last one or none is left. */
function uploadsText(t: Translate, { origin, uploadsLeft, maxUploadsPerHour }: OwnPicture) {
  if (uploadsLeft === 0) {
    return t(origin === "own" ? "people.picture.noUploadsOwn" : "people.picture.noUploads", {
      max: maxUploadsPerHour,
    });
  }
  return uploadsLeft === 1 && origin === "own" ? t("people.picture.lastUpload") : null;
}

/** What to do with the own picture; `back` is the file to bring back with Undo, if there was one. */
type Change =
  | { kind: "save"; file: Blob; square?: CropSquare; builtIn?: string | undefined }
  | { kind: "built-in"; id: string; url: string }
  | { kind: "remove" };

/**
 * Konto > Profil, card "Profilbild" (board Together092, frames 1 and 2): the person's picture or
 * their initials, uploaded with a part chosen first, or removed. Both apply at once and can be
 * undone: the server keeps no original, so Undo sends back the copy that showed before.
 */
export function OwnPictureCard({ me }: { me: Me }) {
  const { t, language, dateLocale, timeZone } = useI18n();
  const queryClient = useQueryClient();
  const own = useQuery({
    queryKey: OWN_PICTURE_KEY,
    queryFn: ({ signal }) => fetchOwnPicture(signal),
  });
  const [problem, setProblem] = useState<string | null>(null);
  // The file of this visit: its part can be chosen again, which a stored copy does not allow.
  const [chosen, setChosen] = useState<ChosenPicture | null>(null);
  const [cropping, setCropping] = useState(false);
  const url = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (url.current !== null) {
        URL.revokeObjectURL(url.current);
      }
    },
    [],
  );

  const change = useMutation({
    mutationFn: async ({ change: next }: { change: Change; undo: boolean }) => {
      const before = own.data;
      const kept =
        before?.origin === "own" && before.picture !== null
          ? await fetchOwnFile(pictureUrl(me.id, before.picture, 256))
          : null;
      const keptBuiltIn = pickedIn(queryClient).get(before?.picture ?? "");
      let answer: OwnPicture;
      if (next.kind === "remove") {
        answer = await removePicture();
      } else if (next.kind === "built-in") {
        answer = await uploadPicture(await renderBuiltIn(next.url));
      } else {
        answer = await uploadPicture(next.file, next.square);
      }
      // Without an upload left the picture cannot come back: the card said so before.
      const back: Change | null =
        before?.origin !== "own"
          ? { kind: "remove" }
          : kept === null || answer.uploadsLeft === 0
            ? null
            : { kind: "save", file: kept, builtIn: keptBuiltIn };
      return { answer, back };
    },
    onSuccess: ({ answer, back }, { change: next, undo }) => {
      const builtIn =
        next.kind === "built-in" ? next.id : next.kind === "save" ? next.builtIn : undefined;
      if (builtIn !== undefined && answer.picture !== null) {
        pickedIn(queryClient).set(answer.picture, builtIn);
        // The file of an earlier upload is not what shows: no part of it to choose again.
        setChosen(null);
      }
      queryClient.setQueryData<OwnPicture>(OWN_PICTURE_KEY, answer);
      // Everywhere the person shows on this page, at once.
      queryClient.setQueryData<Person>(personQuery(me.id).queryKey, (known) =>
        known === undefined ? undefined : { ...known, picture: answer.picture },
      );
      setCropping(false);
      setProblem(null);
      const message = t(next.kind === "remove" ? "people.picture.removed" : "people.picture.saved");
      showToast(
        undo || back === null
          ? { message }
          : { message, undo: () => change.mutate({ change: back, undo: true }) },
      );
    },
    onError: (error, { change: next, undo }) => {
      // The dialog shows its own error; the rest has no place to stand in.
      if (next.kind !== "save" || undo) {
        showErrorToast(failureText(t, error));
      }
      // Pictures may be off now, and a refused file counts as an upload.
      void queryClient.invalidateQueries({ queryKey: OWN_PICTURE_KEY });
    },
  });

  async function choose(file: File, maxBytes: number) {
    setProblem(null);
    change.reset();
    const read = await readPicture(file, maxBytes);
    if ("reason" in read) {
      setProblem(problemText(t, read, maxBytes, language));
      return;
    }
    if (url.current !== null) {
      URL.revokeObjectURL(url.current);
    }
    url.current = read.url;
    setChosen(read);
    setCropping(true);
  }

  const data = own.data;
  if (own.isError && data === undefined) {
    // Nothing to do about a failure here; the card comes back with the next visit.
    return null;
  }
  const title = t("people.picture.title");
  const avatar = (
    <Avatar
      name={me.name}
      person={me.id}
      size="profile"
      src={
        data?.enabled === true && data.picture !== null
          ? pictureUrl(me.id, data.picture, 256)
          : null
      }
    />
  );
  if (data === undefined || !data.enabled) {
    return (
      <Card title={title} padded>
        <div className="own-picture">
          {avatar}
          <div className="own-picture__text">
            {data === undefined ? null : <Hint>{t("people.picture.off")}</Hint>}
          </div>
        </div>
      </Card>
    );
  }
  const busy = change.isPending;
  const uploads = uploadsText(t, data);
  return (
    <Card title={title} description={t("people.picture.lead")} padded>
      <div className="own-picture">
        {avatar}
        <div className="own-picture__text">
          <Hint>
            {t("people.picture.hint", { max: formatLimitBytes(data.maxBytes, language) })}
          </Hint>
          {data.origin === "provider" ? <Hint>{t("people.picture.fromProvider")}</Hint> : null}
          {data.removedAt !== null && data.origin !== "own" ? (
            <Hint>
              {t("people.picture.removedByAdmin", {
                date: dateTimeFormat(dateLocale, {
                  dateStyle: "medium",
                  ...zoneOption(timeZone),
                }).format(data.removedAt),
              })}
            </Hint>
          ) : null}
          {uploads === null ? null : <Hint>{uploads}</Hint>}
          {/* One item of the column: the alert takes no gap of its own while it is empty. */}
          <div>
            <FormAlert>{problem}</FormAlert>
            <div className="own-picture__actions">
              <FileButton
                accept={PICTURE_TYPES}
                aria-disabled={busy}
                onFile={(file) => void choose(file, data.maxBytes)}
              >
                {t("people.picture.upload")}
              </FileButton>
              {chosen !== null && data.origin === "own" ? (
                <Button
                  aria-disabled={busy}
                  onClick={() => {
                    if (!busy) {
                      change.reset();
                      setCropping(true);
                    }
                  }}
                >
                  {t("people.picture.changePart")}
                </Button>
              ) : null}
              {data.origin === "own" ? (
                <Button
                  aria-disabled={busy}
                  onClick={() => {
                    if (!busy) {
                      change.mutate({ change: { kind: "remove" }, undo: false });
                    }
                  }}
                >
                  {t("people.picture.remove")}
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
      <LazyPiece
        source={BUILT_IN}
        props={{
          value:
            data.origin === "own" && data.picture !== null
              ? (pickedIn(queryClient).get(data.picture) ?? null)
              : null,
          disabled: data.uploadsLeft === 0,
          onPick: (id: string, url: string) => {
            if (!busy) {
              change.reset();
              setProblem(null);
              change.mutate({ change: { kind: "built-in", id, url }, undo: false });
            }
          },
        }}
      />
      {cropping && chosen !== null ? (
        <LazyPiece
          source={CROP}
          props={{
            picture: chosen,
            busy,
            error: change.error === null ? null : failureText(t, change.error),
            onSave: (square: CropSquare) => {
              setChosen({ ...chosen, square });
              change.mutate({ change: { kind: "save", file: chosen.file, square }, undo: false });
            },
            onClose: () => setCropping(false),
          }}
        />
      ) : null}
    </Card>
  );
}
