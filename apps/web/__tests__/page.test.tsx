import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import HomePage from "@/app/page";
import { Providers } from "@/components/providers";

describe("HomePage", () => {
  it("renders the MediCore heading and summary", () => {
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
    expect(screen.getByText(/medicore/i)).toBeInTheDocument();
  });
});
