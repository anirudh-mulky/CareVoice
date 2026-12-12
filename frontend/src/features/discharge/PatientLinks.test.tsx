import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, vi } from "vitest";
import { fakeApi } from "@/test/fakeApi";
import { PatientLinks } from "./PatientLinks";

vi.mock("qrcode", () => ({
  default: { toDataURL: vi.fn(async () => "data:image/png;base64,QR") },
}));

afterEach(() => vi.unstubAllGlobals());

test("each link can go out on WhatsApp in the person's language, or be scanned as a QR code", async () => {
  fakeApi({
    "POST /api/v1/delivery/discharges/:id/links": () => ({
      body: [
        {
          recipient_type: "patient",
          name: "Kamala",
          relation: null,
          language: "ta",
          url: "/p/tok-1",
          phone: null,
        },
        {
          recipient_type: "carer",
          name: "Family",
          relation: "daughter",
          language: "ta",
          url: "/p/tok-2",
          phone: "+91 98450 12345",
        },
      ],
    }),
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <PatientLinks dischargeId="d-1" />
    </QueryClientProvider>,
  );

  const carer = await screen.findByRole("link", {
    name: "Send Family (daughter) link on WhatsApp",
  });
  const href = carer.getAttribute("href") ?? "";
  expect(href.startsWith("https://wa.me/919845012345?text=")).toBe(true);
  expect(decodeURIComponent(href.split("text=")[1] ?? "")).toContain(
    "பராமரிப்பு அட்டை",
  );
  // No number on file: WhatsApp opens and lets the nurse pick the chat.
  expect(
    screen
      .getByRole("link", { name: "Send Kamala (patient) link on WhatsApp" })
      .getAttribute("href"),
  ).toMatch(/^https:\/\/wa\.me\/\?text=/);

  await userEvent.click(
    screen.getByRole("button", { name: "Show QR code for Kamala (patient)" }),
  );
  expect(
    await screen.findByRole("img", {
      name: "QR code that opens Kamala (patient)'s link",
    }),
  ).toHaveAttribute("src", "data:image/png;base64,QR");
});
