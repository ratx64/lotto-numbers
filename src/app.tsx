import { useEffect, useRef, useState } from "preact/hooks";
import {
  formatTicketForCopy,
  generateTicket,
  type GeneratedTicket,
} from "./functions/algorithm";
import euroJackpotData from "../eurojackpot_data.json";

type CopyState = "idle" | "copied" | "error";

const HISTORY_LIMIT = 15;
const DRAW_COUNT = euroJackpotData.length;
const LATEST_DRAW_DATE =
  euroJackpotData[euroJackpotData.length - 1]?.date ?? "";

const copyText = async (text: string): Promise<boolean> => {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to legacy execCommand copy below
    }
  }

  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
};

const padNumber = (value: number): string => value.toString().padStart(2, "0");

export const App = () => {
  const [history, setHistory] = useState<GeneratedTicket[]>(() => [
    generateTicket(euroJackpotData),
  ]);
  const [cursor, setCursor] = useState(0);
  const [generation, setGeneration] = useState(0);
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const [ticketAnnouncement, setTicketAnnouncement] = useState("");
  const resetTimerRef = useRef<number | null>(null);

  const data = history[cursor];
  const canGoBack = cursor > 0;
  const { numbers, starNumbers, rationale, disclaimer, closing } = data;
  const formattedTicket = formatTicketForCopy(numbers, starNumbers);

  const clearResetTimer = () => {
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  };

  useEffect(() => clearResetTimer, []);

  const announceTicket = (ticket: GeneratedTicket) => {
    const mains = ticket.numbers.map(padNumber).join(", ");
    const euros = ticket.starNumbers.map(padNumber).join(", ");
    setTicketAnnouncement(`Suggested ticket: Main ${mains}. Euro ${euros}.`);
  };

  const fetchNumbers = () => {
    clearResetTimer();
    setCopyState("idle");
    const next = generateTicket(euroJackpotData);
    setHistory((prev) => {
      const trimmed = prev.slice(0, cursor + 1);
      const updated = [...trimmed, next];
      return updated.length > HISTORY_LIMIT
        ? updated.slice(updated.length - HISTORY_LIMIT)
        : updated;
    });
    setCursor((prev) => Math.min(prev + 1, HISTORY_LIMIT - 1));
    setGeneration((value) => value + 1);
    announceTicket(next);
  };

  const showPrevious = () => {
    if (!canGoBack) {
      return;
    }
    clearResetTimer();
    setCopyState("idle");
    const nextIndex = cursor - 1;
    setCursor(nextIndex);
    setGeneration((value) => value + 1);
    announceTicket(history[nextIndex]);
  };

  const handleCopy = async () => {
    clearResetTimer();
    const ok = await copyText(formattedTicket);
    setCopyState(ok ? "copied" : "error");
    if (ok) {
      resetTimerRef.current = window.setTimeout(() => {
        setCopyState("idle");
        resetTimerRef.current = null;
      }, 2000);
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === "n" || key === "r") {
        event.preventDefault();
        fetchNumbers();
      } else if (key === "c") {
        const selection = window.getSelection()?.toString();
        if (!selection) {
          event.preventDefault();
          void handleCopy();
        }
      } else if (key === "p") {
        if (canGoBack) {
          event.preventDefault();
          showPrevious();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  return (
    <main className="app">
      <section className="ticket" aria-label="EuroJackpot ticket suggestion">
        <header className="ticket__header">
          <h1>EuroJackpot Numbers</h1>
          <span className="ticket__format" aria-hidden="true">
            5 + 2
          </span>
        </header>

        <div className="ticket__body">
          <div className="ticket__rows">
            <div className="numbers-group">
              <h2>Main · 1 to 50</h2>
              <ol className="balls balls--main" aria-label="Main numbers">
                {numbers.map((number, index) => (
                  <li
                    key={`main-${index}`}
                    aria-label={`Main number ${padNumber(number)}`}
                  >
                    <span
                      className="ball__value"
                      key={`main-v-${generation}-${index}`}
                    >
                      {padNumber(number)}
                    </span>
                  </li>
                ))}
              </ol>
            </div>

            <span className="ticket__plus" aria-hidden="true">
              +
            </span>

            <div className="numbers-group">
              <h2>Euro · 1 to 12</h2>
              <ol className="balls balls--euro" aria-label="Euro numbers">
                {starNumbers.map((number, index) => (
                  <li
                    key={`euro-${index}`}
                    aria-label={`Euro number ${padNumber(number)}`}
                  >
                    <span
                      className="ball__value"
                      key={`euro-v-${generation}-${index}`}
                    >
                      {padNumber(number)}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </div>

          <div className="actions">
            <button
              type="button"
              className="generate"
              onClick={fetchNumbers}
              title="Generate a new line (N)"
            >
              New numbers
            </button>
            <button
              type="button"
              className={`copy${copyState === "copied" ? " copy--copied" : ""}${copyState === "error" ? " copy--error" : ""}`}
              onClick={() => void handleCopy()}
              aria-label={
                copyState === "copied"
                  ? `Copied ${formattedTicket}`
                  : `Copy ${formattedTicket}`
              }
              title={`Copy ${formattedTicket} (C)`}
            >
              {copyState === "copied" ? (
                <>
                  <svg
                    className="btn-icon"
                    viewBox="0 0 16 16"
                    width="15"
                    height="15"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M3.25 8.5 6.5 11.75 12.75 4.5"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span>Copied</span>
                </>
              ) : (
                <span>Copy</span>
              )}
            </button>
            <button
              type="button"
              className="previous"
              onClick={showPrevious}
              disabled={!canGoBack}
              aria-label="Previous suggestion"
              title="Previous line (P)"
            >
              <svg
                className="btn-icon"
                viewBox="0 0 16 16"
                width="15"
                height="15"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M9.75 3.75 5.5 8l4.25 4.25"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>Previous</span>
            </button>
          </div>

          {copyState === "copied" && (
            <p className="copy-confirm">
              Copied <code>{formattedTicket}</code>
            </p>
          )}

          {copyState === "error" && (
            <div className="copy-fallback" role="alert">
              <span>Clipboard blocked — select and copy:</span>
              <code className="copy-fallback__code">{formattedTicket}</code>
            </div>
          )}

          <span
            className="visually-hidden"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {ticketAnnouncement}
          </span>
          <span className="visually-hidden" role="status" aria-live="polite">
            {copyState === "copied" ? `Copied ${formattedTicket}` : ""}
          </span>
        </div>

        <div className="note">
          <h2>How these were picked</h2>
          <p>{rationale}</p>
        </div>

        <details className="disclaimer">
          <summary>
            <span>For fun only · 1 in 139,838,160 odds</span>
            <svg
              className="disclaimer__chevron"
              viewBox="0 0 16 16"
              width="14"
              height="14"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M4 6l4 4 4-4"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </summary>
          <div className="disclaimer__body">
            <p>{disclaimer}</p>
            <p>{closing}</p>
            {LATEST_DRAW_DATE && (
              <p className="disclaimer__meta">
                Draw history: {DRAW_COUNT.toLocaleString("en-US")} EuroJackpot
                draws through {LATEST_DRAW_DATE}.
              </p>
            )}
          </div>
        </details>
      </section>
    </main>
  );
};
