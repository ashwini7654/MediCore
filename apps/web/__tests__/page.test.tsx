import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import HomePage from "@/app/page";
import { Providers } from "@/components/providers";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
  }),
  usePathname: () => "/",
}));

describe("HomePage role launcher", () => {
  beforeEach(() => {
    pushMock.mockClear();
    window.sessionStorage.clear();
  });

  it("renders the MediCore heading and all seven role workspace cards", () => {
    render(
      <Providers>
        <HomePage />
      </Providers>
    );

    expect(
      screen.getByRole("heading", {
        name: /hospital, appointment & patient care management/i,
      })
    ).toBeInTheDocument();

    expect(
      screen.getByRole("heading", { name: "Patient" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Receptionist" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Doctor" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Nurse" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Laboratory Technician" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Billing Officer" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Hospital Administrator" })
    ).toBeInTheDocument();
  });

  it("selects a role and navigates to /workspace", () => {
    render(
      <Providers>
        <HomePage />
      </Providers>
    );

    fireEvent.click(
      screen.getByRole("button", { name: /laboratory technician/i })
    );

    expect(window.sessionStorage.getItem("medicore_active_role")).toBe(
      "lab_technician"
    );
    expect(pushMock).toHaveBeenCalledWith("/workspace");
  });
});
