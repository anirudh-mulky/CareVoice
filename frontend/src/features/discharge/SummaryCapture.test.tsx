import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { SummaryCapture } from "./SummaryCapture";

const photo = (name: string) => new File([name], `${name}.jpg`, { type: "image/jpeg" });

function setup() {
  const onRead = vi.fn();
  const onReadPages = vi.fn();
  render(<SummaryCapture busy={false} onRead={onRead} onReadPages={onReadPages} />);
  return { onRead, onReadPages };
}

test("one photo is not read: staff take every page, then read them all together", async () => {
  const { onRead, onReadPages } = setup();
  await userEvent.upload(screen.getByLabelText("Take a photo of the discharge summary"), photo("p1"));
  expect(await screen.findByRole("heading", { name: "1 page taken" })).toBeInTheDocument();
  expect(onRead).not.toHaveBeenCalled();
  expect(onReadPages).not.toHaveBeenCalled();

  await userEvent.upload(screen.getByLabelText("Take a photo of page 2"), photo("p2"));
  await userEvent.upload(screen.getByLabelText("Take a photo of page 3"), photo("p3"));
  expect(await screen.findByRole("heading", { name: "3 pages taken" })).toBeInTheDocument();
  expect(onReadPages).not.toHaveBeenCalled();

  await userEvent.click(screen.getByRole("button", { name: /Done, read all 3 pages/ }));
  expect(onReadPages).toHaveBeenCalledTimes(1);
  const pages = onReadPages.mock.calls[0]![0] as Blob[];
  expect(await Promise.all(pages.map((p) => p.text()))).toEqual(["p1", "p2", "p3"]);
  expect(onRead).not.toHaveBeenCalled();
});

test("a page taken by mistake can be removed, and the rest keep their order", async () => {
  const { onReadPages } = setup();
  await userEvent.upload(screen.getByLabelText("Upload the discharge summary"), [
    photo("p1"),
    photo("blurred"),
    photo("p2"),
  ]);
  expect(await screen.findByRole("heading", { name: "3 pages taken" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Remove page 2" }));
  expect(screen.getByRole("heading", { name: "2 pages taken" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /Done, read all 2 pages/ }));
  const pages = onReadPages.mock.calls[0]![0] as Blob[];
  expect(await Promise.all(pages.map((p) => p.text()))).toEqual(["p1", "p2"]);
});

test("start over clears every page", async () => {
  setup();
  await userEvent.upload(screen.getByLabelText("Take a photo of the discharge summary"), photo("p1"));
  await userEvent.click(await screen.findByRole("button", { name: /Start over/ }));
  expect(screen.getByRole("heading", { name: "Snap the discharge summary" })).toBeInTheDocument();
});

test("a single PDF already holds every page, so it is read at once", async () => {
  const { onRead, onReadPages } = setup();
  const pdf = new File(["%PDF"], "summary.pdf", { type: "application/pdf" });
  await userEvent.upload(screen.getByLabelText("Upload the discharge summary"), pdf);
  await waitFor(() => expect(onRead).toHaveBeenCalledWith(pdf, "application/pdf"));
  expect(onReadPages).not.toHaveBeenCalled();
});

test("no more than ten pages can be added", async () => {
  setup();
  const eleven = Array.from({ length: 11 }, (_, i) => photo(`p${i + 1}`));
  await userEvent.upload(screen.getByLabelText("Upload the discharge summary"), eleven);
  expect(await screen.findByRole("heading", { name: "10 pages taken" })).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent(/10 pages at most/);
  expect(screen.queryByLabelText(/Take a photo of page 11/)).not.toBeInTheDocument();
});
