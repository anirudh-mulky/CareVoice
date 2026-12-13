import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PhoneZoom } from "./PhoneZoom";

function screenIs(phone: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: phone && query.includes("max-width"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

/** A field like the case record's: it saves when it loses focus. */
function Form({ onSave }: { onSave: (v: string) => void }) {
  return (
    <PhoneZoom>
      <label htmlFor="name">Patient name</label>
      <input
        id="name"
        defaultValue="Ramesh"
        onBlur={(e) => onSave(e.target.value)}
      />
      <label htmlFor="notes">Notes</label>
      <textarea
        id="notes"
        defaultValue={"line one"}
        onBlur={(e) => onSave(e.target.value)}
      />
      <label htmlFor="sex">Sex</label>
      <select id="sex" defaultValue="male">
        <option value="male">Male</option>
      </select>
    </PhoneZoom>
  );
}

/** A field like the discharge card's: React holds its value. */
function Controlled() {
  const [value, setValue] = useState("Timolol");
  return (
    <PhoneZoom>
      <label htmlFor="drug">Medicine</label>
      <input
        id="drug"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <p>Now: {value}</p>
    </PhoneZoom>
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("PhoneZoom", () => {
  it("opens a tapped field full screen on a phone and saves it back", async () => {
    screenIs(true);
    const onSave = vi.fn();
    render(<Form onSave={onSave} />);
    await userEvent.click(screen.getByLabelText("Patient name"));

    const sheet = screen.getByRole("dialog", { name: "Patient name" });
    const big = sheet.querySelector("textarea")!;
    expect(big).toHaveValue("Ramesh");
    await userEvent.clear(big);
    await userEvent.type(big, "Ramesh Kumar");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.getElementById("name")).toHaveValue("Ramesh Kumar");
    expect(onSave).toHaveBeenLastCalledWith("Ramesh Kumar");
  });

  it("updates a field React controls", async () => {
    screenIs(true);
    render(<Controlled />);
    await userEvent.click(screen.getByLabelText("Medicine"));
    const big = screen.getByRole("dialog").querySelector("textarea")!;
    await userEvent.clear(big);
    await userEvent.type(big, "Timolol 0.5%");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Now: Timolol 0.5%")).toBeInTheDocument();
  });

  it("keeps the old value when cancelled", async () => {
    screenIs(true);
    const onSave = vi.fn();
    render(<Form onSave={onSave} />);
    await userEvent.click(screen.getByLabelText("Notes"));
    const big = screen.getByRole("dialog").querySelector("textarea")!;
    await userEvent.type(big, " and two");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.getElementById("notes")).toHaveValue("line one");
    expect(onSave).not.toHaveBeenCalledWith("line one and two");
  });

  it("leaves menus alone and does nothing on a large screen", async () => {
    screenIs(true);
    const { unmount } = render(<Form onSave={vi.fn()} />);
    await userEvent.click(screen.getByLabelText("Sex"));
    expect(screen.queryByRole("dialog")).toBeNull();
    unmount();

    screenIs(false);
    render(<Form onSave={vi.fn()} />);
    await userEvent.click(screen.getByLabelText("Patient name"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByLabelText("Patient name")).toHaveFocus();
  });
});
