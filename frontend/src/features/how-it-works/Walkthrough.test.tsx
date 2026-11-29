import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, vi } from "vitest";
import { routes } from "@/app/routes";
import { COPY } from "./content";

const health = () => Response.json({ status: "ok", mode: "demo", version: "0.1.0" });

function open(path: string) {
  vi.stubGlobal("fetch", vi.fn(async () => health()));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("the header and the main screen both open the walkthrough", async () => {
  const router = open("/");
  expect(screen.getByRole("link", { name: /See how it works/ })).toHaveAttribute("href", "/how-it-works");

  await userEvent.click(screen.getByRole("link", { name: "Walkthrough" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/how-it-works"));
  expect(await screen.findByRole("heading", { level: 1, name: COPY.en.title })).toBeInTheDocument();
});

test("the whole story is there as text, in order", async () => {
  open("/how-it-works");
  const headings = await screen.findAllByRole("heading", { level: 2 });
  expect(headings.map((h) => h.textContent)).toEqual(COPY.en.steps.map((s, i) => `${i + 1}. ${s.title}`));
  // Once in the screen-reader story, once in the visible caption.
  expect(screen.getAllByText(COPY.en.intro)).toHaveLength(2);
});

test("switching language translates the story and follows that language's patient", async () => {
  const router = open("/how-it-works");
  const langs = await screen.findByRole("group", { name: COPY.en.languageLabel });

  await userEvent.click(within(langs).getByRole("button", { name: "हिंदी" }));

  expect(router.state.location.search).toBe("?lang=hi");
  expect(await screen.findByRole("heading", { level: 1, name: COPY.hi.title })).toBeInTheDocument();
  expect(screen.getAllByText(COPY.hi.intro).length).toBeGreaterThan(0);
  expect(COPY.hi.story.name).toBe("Sunita");
  // Sunita's phone shows her own Hindi care card.
  expect(screen.getAllByText(COPY.hi.story.redFlagsTitle).length).toBeGreaterThan(0);
  expect(within(screen.getByRole("group", { name: COPY.hi.languageLabel })).getByRole("button", { name: "हिंदी" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("scrolling moves through the steps, and the step bar jumps to one", async () => {
  // A track 11 screens tall (opening + 9 steps + ending) on a 1000 px screen.
  vi.spyOn(window, "innerHeight", "get").mockReturnValue(1000);
  let top = 0;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () => ({ top, height: 11000, bottom: top + 11000, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) }) as DOMRect,
  );
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(11000);
  const scrollTo = vi.fn();
  vi.stubGlobal("scrollTo", scrollTo);

  open("/how-it-works");
  const bar = await screen.findByRole("navigation", { name: "Steps" });
  expect(within(bar).queryByRole("button", { current: "step" })).toBeNull(); // the opening

  // Halfway through segment 6 = step 6 ("Telling how they feel").
  top = -(6.5 / 11) * 10000;
  act(() => {
    window.dispatchEvent(new Event("scroll"));
  });
  await waitFor(() =>
    expect(within(bar).getByRole("button", { name: /^Step 6 of 9: Telling how they feel/ })).toHaveAttribute("aria-current", "step"),
  );

  await userEvent.click(within(bar).getByRole("button", { name: /^Step 2 of 9:/ }));
  const target = scrollTo.mock.calls.at(-1)?.[0] as { top: number };
  // Step 2 sits in segment 2: its middle is at 2.5 / 11 of the scroll room, from the track's top.
  expect(target.top).toBeCloseTo(top + window.scrollY + (2.5 / 11) * 10000, 0);
});
