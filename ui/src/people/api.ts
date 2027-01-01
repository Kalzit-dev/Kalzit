import { expectShape, isRecord, request } from "../api/client";
import { withBase } from "../lib/basePath";

/** What others see of a person next to their name (docs/api/profiles.md). */
export interface Person {
  userId: string;
  /** What they do, in their own words; "" for nothing. */
  job: string;
  /** The version of the picture that shows; null: their initials. */
  picture: string | null;
}

/** The most ids one request takes. */
export const MAX_PEOPLE = 100;

function isPerson(value: unknown): value is Person {
  return (
    isRecord(value) &&
    typeof value.userId === "string" &&
    typeof value.job === "string" &&
    (value.picture === null || typeof value.picture === "string")
  );
}

function isPeople(value: unknown): value is { items: Person[] } {
  return isRecord(value) && Array.isArray(value.items) && value.items.every(isPerson);
}

/** People the caller may not read about are left out of the answer. */
export async function fetchPeople(ids: readonly string[]): Promise<Person[]> {
  const path = `/api/people?ids=${ids.map(encodeURIComponent).join(",")}`;
  return expectShape(await request("GET", path), isPeople, "people").items;
}

/** The sides the server keeps of each picture, in pixels. */
export type PictureSize = 64 | 128 | 256;

/**
 * The address of a picture. It names the version, so it changes with every new picture and an
 * open page shows that at once.
 */
export function pictureUrl(userId: string, version: string, size: PictureSize): string {
  return withBase(
    `/api/users/${encodeURIComponent(userId)}/picture?size=${size}&v=${encodeURIComponent(version)}`,
  );
}

/** The person's own picture, as their account shows it. */
export interface OwnPicture {
  /** False: pictures are off on this server. */
  enabled: boolean;
  picture: string | null;
  origin: "own" | "provider" | null;
  /** When an administrator removed the last one; null after an upload. */
  removedAt: number | null;
  maxBytes: number;
  maxUploadsPerHour: number;
  /** How many of them are left now; bringing a picture back takes one too. */
  uploadsLeft: number;
}

function isOwnPicture(value: unknown): value is OwnPicture {
  return (
    isRecord(value) &&
    typeof value.enabled === "boolean" &&
    (value.picture === null || typeof value.picture === "string") &&
    (value.origin === null || value.origin === "own" || value.origin === "provider") &&
    (value.removedAt === null || typeof value.removedAt === "number") &&
    typeof value.maxBytes === "number" &&
    typeof value.maxUploadsPerHour === "number" &&
    typeof value.uploadsLeft === "number"
  );
}

const ownPicture = (value: unknown) => expectShape(value, isOwnPicture, "picture");

export async function fetchOwnPicture(signal?: AbortSignal): Promise<OwnPicture> {
  return ownPicture(await request("GET", "/api/me/picture", undefined, { signal }));
}

/** A square of a picture, in pixels of the picture as it is shown (its Exif turn applied). */
export interface Square {
  x: number;
  y: number;
  size: number;
}

/** Stores a file as the person's picture: the square of it, or the largest one in the middle. */
export async function uploadPicture(file: Blob, square?: Square): Promise<OwnPicture> {
  const query = square === undefined ? "" : `?x=${square.x}&y=${square.y}&size=${square.size}`;
  return ownPicture(await request("PUT", `/api/me/picture${query}`, file));
}

/** Removes the person's own picture; the one of the sign-in service shows again. */
export async function removePicture(): Promise<OwnPicture> {
  return ownPicture(await request("DELETE", "/api/me/picture"));
}

export async function removeMemberPicture(orgId: string, userId: string): Promise<void> {
  const path = `/api/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}/picture`;
  await request("DELETE", path);
}

export async function removeUserPicture(userId: string): Promise<void> {
  await request("DELETE", `/api/admin/users/${encodeURIComponent(userId)}/picture`);
}
