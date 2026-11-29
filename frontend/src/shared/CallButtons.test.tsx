import { render, screen } from "@testing-library/react";
import { CallButtons } from "./CallButtons";

test("each contact is one tap to call, the patient first", () => {
  render(
    <CallButtons
      urgent
      contacts={[
        { name: "Murugan", relation: "patient", phone: "+91 90000 10003" },
        { name: "Lakshmi", relation: "daughter", phone: "+91 98450 12345" },
      ]}
    />,
  );
  expect(screen.getByRole("link", { name: /Call Murugan/ })).toHaveAttribute("href", "tel:+919000010003");
  expect(screen.getByRole("link", { name: /Call Lakshmi \(daughter\)/ })).toHaveAttribute("href", "tel:+919845012345");
});

test("says so when there is no number to call", () => {
  render(<CallButtons contacts={[]} />);
  expect(screen.getByText("No phone number on file for this patient.")).toBeInTheDocument();
});
