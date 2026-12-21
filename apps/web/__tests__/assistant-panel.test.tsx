import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AssistantPanel } from "@/components/assistant/assistant-panel";
import { Providers } from "@/components/providers";
import type { AssistantStreamer } from "@/components/session-context";
import type { Role } from "@/lib/types";

function renderAssistant({
  role = "doctor",
  aiAvailable = true,
  streamer,
}: {
  role?: Role;
  aiAvailable?: boolean;
  streamer?: AssistantStreamer;
} = {}) {
  return render(
    <Providers
      initialRole={role}
      initialAiAvailable={aiAvailable}
      assistantStreamer={streamer}
    >
      <AssistantPanel open onClose={() => undefined} />
    </Providers>
  );
}

describe("AssistantPanel", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it("rejects empty prompt submissions with an inline validation error", () => {
    renderAssistant();

    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(screen.getByRole("alert")).toHaveTextContent(
      /enter a question before sending/i
    );
  });

  it("streams response progressively and renders authorized source citations", async () => {
    const streamer: AssistantStreamer = async ({ onChunk, onCitations }) => {
      onChunk("Authorized");
      await Promise.resolve();
      onChunk("Authorized encounter summary ready.");
      const citations = [
        {
          id: "ENC-701",
          resourceType: "encounter" as const,
          label: "ENC-701 · Aarav Nair",
          href: "/clinical",
        },
      ];
      onCitations?.(citations);
      return {
        text: "Authorized encounter summary ready.",
        citations,
        cancelled: false,
      };
    };

    renderAssistant({ streamer });

    fireEvent.change(screen.getByLabelText("Ask MediCore assistant"), {
      target: { value: "Summarize encounters" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(
      await screen.findByText(/authorized encounter summary ready/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /enc-701 · aarav nair/i })
    ).toHaveAttribute("href", "/clinical");
  });

  it("cancels an in-flight stream cleanly when Cancel is clicked", async () => {
    const streamer: AssistantStreamer = ({ signal, onChunk }) =>
      new Promise((resolve) => {
        onChunk("Partial reply");
        signal.addEventListener("abort", () => {
          resolve({
            text: "Partial reply",
            citations: [],
            cancelled: true,
          });
        });
      });

    renderAssistant({ streamer });

    fireEvent.change(screen.getByLabelText("Ask MediCore assistant"), {
      target: { value: "Show upcoming appointments" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByText(/streaming response/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(await screen.findByText(/response stopped/i)).toBeInTheDocument();
    expect(screen.getByText(/partial reply/i)).toBeInTheDocument();
  });

  it("shows a safe error state and retries successfully", async () => {
    const streamer = vi
      .fn<AssistantStreamer>()
      .mockRejectedValueOnce(new Error("Internal stack trace detail"))
      .mockResolvedValueOnce({
        text: "Recovered appointment summary.",
        citations: [],
        cancelled: false,
      });

    renderAssistant({ streamer });

    fireEvent.change(screen.getByLabelText("Ask MediCore assistant"), {
      target: { value: "Appointments today" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(
      await screen.findByText(/unable to complete this request right now/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/stack trace/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(
      await screen.findByText(/recovered appointment summary/i)
    ).toBeInTheDocument();
    expect(streamer).toHaveBeenCalledTimes(2);
  });

  it("renders a graceful fallback when AI is unavailable", () => {
    renderAssistant({ aiAvailable: false });

    expect(screen.getByRole("status")).toHaveTextContent(
      /assistant unavailable/i
    );
    expect(screen.getByLabelText("Ask MediCore assistant")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });

  it("allows submitting a correction note on a completed answer", async () => {
    const streamer: AssistantStreamer = async () => ({
      text: "One open invoice found.",
      citations: [],
      cancelled: false,
    });

    renderAssistant({ role: "billing_officer", streamer });

    fireEvent.change(screen.getByLabelText("Ask MediCore assistant"), {
      target: { value: "Show invoices" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(
      await screen.findByText(/one open invoice found/i)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Suggest correction" }));
    fireEvent.change(screen.getByLabelText("Correction note"), {
      target: { value: "Two invoices are currently open." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save correction" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          /correction noted: two invoices are currently open\./i
        )
      ).toBeInTheDocument();
    });
  });
});
