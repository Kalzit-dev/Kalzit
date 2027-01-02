import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import * as api from "./api";
import { personQuery, usePerson } from "./people";
import { useWithPicture } from "./withPicture";

function Job({ id }: { id: string }) {
  const person = usePerson(id);
  return <span>{person === undefined ? `${id}: …` : `${id}: ${person.job || "–"}`}</span>;
}

function Pictured({ ids }: { ids: string[] }) {
  return <output>{[...useWithPicture(ids, true)].join(",")}</output>;
}

function show(children: ReactNode) {
  render(<QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>);
}

const person = (userId: string): api.Person => ({
  userId,
  job: `job of ${userId}`,
  picture: userId === "b" ? "v1" : null,
});

describe("people", () => {
  let fetchPeople: MockInstance<typeof api.fetchPeople>;
  beforeEach(() => {
    fetchPeople = vi
      .spyOn(api, "fetchPeople")
      .mockImplementation(async (ids) => ids.filter((id) => id !== "gone").map(person));
  });

  it("asks about everyone on the page in one request, each person once", async () => {
    show(
      <>
        <Job id="a" />
        <Job id="b" />
        <Job id="a" />
        <Job id="gone" />
      </>,
    );
    expect(await screen.findByText("b: job of b")).toBeTruthy();
    expect(screen.getAllByText("a: job of a")).toHaveLength(2);
    // Left out of the answer: known to have nothing, not asked about again.
    expect(screen.getByText("gone: –")).toBeTruthy();
    expect(fetchPeople.mock.calls).toEqual([[["a", "b", "gone"]]]);
  });

  it("watches a person once, however many avatars show them", async () => {
    const client = new QueryClient();
    const list = (rows: number) => (
      <QueryClientProvider client={client}>
        {Array.from({ length: rows }, (_, row) => `row ${row}`).map((row) => (
          <Job key={row} id="a" />
        ))}
      </QueryClientProvider>
    );
    const { rerender } = render(list(50));
    expect(await screen.findAllByText("a: job of a")).toHaveLength(50);
    const query = client.getQueryCache().find({ queryKey: personQuery("a").queryKey });
    expect(query?.getObserversCount()).toBe(1);
    // A change reaches every one of them.
    act(() => {
      client.setQueryData(personQuery("a").queryKey, { ...person("a"), job: "new" });
    });
    expect(await screen.findAllByText("a: new")).toHaveLength(50);
    rerender(list(1));
    expect(query?.getObserversCount()).toBe(1);
    rerender(list(0));
    expect(query?.getObserversCount()).toBe(0);
  });

  it("splits more people than one request takes", async () => {
    const ids = Array.from({ length: api.MAX_PEOPLE + 5 }, (_, index) => `p${index}`);
    show(ids.map((id) => <Job key={id} id={id} />));
    await screen.findByText("p104: job of p104");
    expect(fetchPeople.mock.calls.map(([asked]) => asked.length)).toEqual([api.MAX_PEOPLE, 5]);
  });

  it("names those who show a picture", async () => {
    show(<Pictured ids={["a", "b"]} />);
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("b"));
  });
});

describe("pictureUrl", () => {
  it("names the version, so a new picture has a new address", () => {
    expect(api.pictureUrl("u 1", "abc", 64)).toBe("/api/users/u%201/picture?size=64&v=abc");
  });
});
