"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSession } from "@/components/session-context";
import {
  AssistantInputError,
  AssistantUnavailableError,
  streamAssistantResponse,
  validatePrompt,
} from "@/lib/assistant";
import { ROLE_METADATA } from "@/lib/permissions";
import type { AssistantCitation, AssistantMessage } from "@/lib/types";

function createMessageId(): string {
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

interface AssistantPanelProps {
  open: boolean;
  onClose: () => void;
}

export function AssistantPanel({ open, onClose }: AssistantPanelProps) {
  const { session, aiAvailable, assistantStreamer } = useSession();
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [prompt, setPrompt] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [activeCorrectionId, setActiveCorrectionId] = useState<string | null>(
    null
  );
  const [correctionDraft, setCorrectionDraft] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const lastPromptRef = useRef<string | null>(null);

  useEffect(() => {
    setMessages([]);
    setInputError(null);
    setActiveCorrectionId(null);
    setCorrectionDraft("");
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
  }, [session.role]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  if (!open) {
    return null;
  }

  const runPrompt = async (rawPrompt: string) => {
    setInputError(null);

    let cleanPrompt: string;
    try {
      cleanPrompt = validatePrompt(rawPrompt);
    } catch (err) {
      setInputError(
        err instanceof AssistantInputError
          ? err.message
          : "Enter a valid question."
      );
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    lastPromptRef.current = cleanPrompt;

    const userMsgId = createMessageId();
    const assistantMsgId = createMessageId();
    const now = new Date().toISOString();

    setMessages((prev) => [
      ...prev,
      {
        id: userMsgId,
        role: "user",
        content: cleanPrompt,
        status: "complete",
        createdAt: now,
      },
      {
        id: assistantMsgId,
        role: "assistant",
        content: "",
        status: "streaming",
        createdAt: now,
      },
    ]);
    setPrompt("");
    setIsStreaming(true);

    const streamer = assistantStreamer ?? streamAssistantResponse;

    try {
      const result = await streamer({
        prompt: cleanPrompt,
        session,
        aiAvailable,
        signal: controller.signal,
        onChunk: (accumulated: string) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, content: accumulated } : m
            )
          );
        },
        onCitations: (citations: AssistantCitation[]) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, citations } : m
            )
          );
        },
      });

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                content: result.text,
                citations: result.cancelled ? [] : result.citations,
                status: result.cancelled ? "cancelled" : "complete",
              }
            : m
        )
      );
    } catch (err) {
      const safeMessage =
        err instanceof AssistantUnavailableError
          ? err.message
          : "Unable to complete this request right now. Please try again.";

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                status: "error",
                errorMessage: safeMessage,
              }
            : m
        )
      );
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setIsStreaming(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isStreaming || !aiAvailable) {
      return;
    }
    void runPrompt(prompt);
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const handleRetry = () => {
    if (!aiAvailable || isStreaming || !lastPromptRef.current) {
      return;
    }
    void runPrompt(lastPromptRef.current);
  };

  const handleHelpful = (messageId: string) => {
    setActiveCorrectionId(null);
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? {
              ...m,
              feedback: {
                rating: "helpful",
                submittedAt: new Date().toISOString(),
              },
            }
          : m
      )
    );
  };

  const handleOpenCorrection = (messageId: string) => {
    setActiveCorrectionId(messageId);
    setCorrectionDraft("");
  };

  const handleSaveCorrection = (messageId: string) => {
    const note = correctionDraft.trim();
    if (!note) {
      return;
    }
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? {
              ...m,
              feedback: {
                rating: "needs_correction",
                correctionNote: note,
                submittedAt: new Date().toISOString(),
              },
            }
          : m
      )
    );
    setActiveCorrectionId(null);
    setCorrectionDraft("");
  };

  return (
    <aside
      aria-label="Assistant panel"
      className="flex h-full w-full flex-col border-l border-slate-200 bg-white lg:w-96"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Assistant</h2>
          <p className="text-xs text-slate-500">
            Scoped to {ROLE_METADATA[session.role].label} records
          </p>
        </div>
        <div className="flex items-center gap-2">
          {messages.length > 0 && !isStreaming ? (
            <button
              type="button"
              onClick={() => setMessages([])}
              className="rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              Clear
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close assistant"
            className="rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
          >
            Close
          </button>
        </div>
      </div>

      {!aiAvailable ? (
        <div
          role="status"
          className="m-4 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700"
        >
          <p className="font-medium text-slate-900">Assistant unavailable</p>
          <p className="mt-1 text-xs text-slate-600">
            The assistant service is currently offline. All scheduling,
            clinical, laboratory, billing, and administration workflows remain
            fully usable.
          </p>
        </div>
      ) : null}

      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {messages.length === 0 ? (
          <div className="space-y-3 text-xs text-slate-500">
            <p>
              Ask a question grounded in records authorized for your active
              role. Responses cite source records directly.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!aiAvailable || isStreaming}
                onClick={() => void runPrompt("Summarize my authorized overview")}
                className="rounded-md border border-slate-200 px-2.5 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Summarize overview
              </button>
              <button
                type="button"
                disabled={!aiAvailable || isStreaming}
                onClick={() => void runPrompt("Show upcoming appointments")}
                className="rounded-md border border-slate-200 px-2.5 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Upcoming appointments
              </button>
              <button
                type="button"
                disabled={!aiAvailable || isStreaming}
                onClick={() => void runPrompt("Check lab status")}
                className="rounded-md border border-slate-200 px-2.5 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Check lab status
              </button>
            </div>
          </div>
        ) : null}

        {messages.map((message) => (
          <div
            key={message.id}
            className={
              message.role === "user"
                ? "ml-8 rounded-lg bg-brand-600 px-3.5 py-2.5 text-sm text-white"
                : "mr-4 space-y-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-800"
            }
          >
            {message.status === "error" ? (
              <div className="space-y-2">
                <p className="text-xs font-medium text-red-700">
                  {message.errorMessage}
                </p>
                <button
                  type="button"
                  onClick={handleRetry}
                  disabled={!aiAvailable || isStreaming}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Retry
                </button>
              </div>
            ) : (
              <p className="whitespace-pre-wrap leading-relaxed">
                {message.content ||
                  (message.status === "streaming" ? "Thinking..." : "")}
                {message.status === "streaming" ? (
                  <span
                    aria-hidden="true"
                    className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-slate-500 align-middle"
                  />
                ) : null}
              </p>
            )}

            {message.role === "assistant" && message.status === "streaming" ? (
              <p className="text-xs text-slate-500">Streaming response</p>
            ) : null}

            {message.role === "assistant" && message.status === "cancelled" ? (
              <p className="text-xs text-slate-500">Response stopped</p>
            ) : null}

            {message.role === "assistant" &&
            message.status === "complete" &&
            message.citations &&
            message.citations.length > 0 ? (
              <div className="border-t border-slate-200 pt-2">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Sources
                </p>
                <ul className="mt-1.5 flex flex-wrap gap-1.5">
                  {message.citations.map((citation) => (
                    <li key={citation.id}>
                      <Link
                        href={citation.href}
                        className="inline-flex rounded border border-slate-200 bg-white px-2 py-0.5 text-xs text-brand-700 hover:bg-brand-50"
                      >
                        {citation.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {message.role === "assistant" && message.status === "complete" ? (
              <div className="border-t border-slate-200 pt-2">
                {message.feedback ? (
                  <p className="text-xs text-slate-600">
                    {message.feedback.rating === "helpful"
                      ? "Feedback saved: helpful."
                      : `Correction noted: ${message.feedback.correctionNote}`}
                  </p>
                ) : (
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => handleHelpful(message.id)}
                      className="rounded px-2 py-1 text-slate-600 hover:bg-slate-200"
                    >
                      Helpful
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenCorrection(message.id)}
                      className="rounded px-2 py-1 text-slate-600 hover:bg-slate-200"
                    >
                      Suggest correction
                    </button>
                  </div>
                )}

                {activeCorrectionId === message.id ? (
                  <div className="mt-2 space-y-2">
                    <label
                      htmlFor={`correction-${message.id}`}
                      className="sr-only"
                    >
                      Correction note
                    </label>
                    <textarea
                      id={`correction-${message.id}`}
                      rows={2}
                      value={correctionDraft}
                      onChange={(e) => setCorrectionDraft(e.target.value)}
                      placeholder="Describe what should be corrected..."
                      className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-brand-600 focus:outline-none"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleSaveCorrection(message.id)}
                        className="rounded bg-brand-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-brand-700"
                      >
                        Save correction
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveCorrectionId(null)}
                        className="rounded px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-200"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ))}
      </div>

      <form
        onSubmit={handleSubmit}
        className="border-t border-slate-200 p-3"
        noValidate
      >
        <label htmlFor="assistant-prompt" className="sr-only">
          Ask MediCore assistant
        </label>
        <div className="flex items-end gap-2">
          <textarea
            id="assistant-prompt"
            rows={2}
            value={prompt}
            onChange={(e) => {
              setPrompt(e.target.value);
              if (inputError) {
                setInputError(null);
              }
            }}
            disabled={!aiAvailable}
            placeholder={
              aiAvailable
                ? "Ask about authorized records..."
                : "Assistant unavailable"
            }
            className="flex-1 resize-none rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
          />
          {isStreaming ? (
            <button
              type="button"
              onClick={handleCancel}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
          ) : (
            <button
              type="submit"
              disabled={!aiAvailable}
              className="rounded-md bg-brand-600 px-3 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Send
            </button>
          )}
        </div>
        {inputError ? (
          <p role="alert" className="mt-1.5 text-xs text-red-700">
            {inputError}
          </p>
        ) : null}
      </form>
    </aside>
  );
}
