import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import type { Message, SquadEvent } from "../lib/data/types";
import { getMessages } from "../lib/data/api";
import { useMe, useStore } from "../lib/data/store";
import { fmtDay, fmtTime } from "../lib/format";
import { rankSlots, rankSuggestions } from "../lib/results";
import { Avatar } from "./Avatar";

type SocketStatus = "connecting" | "connected" | "reconnecting" | "error";
type ServerFrame =
  | { type: "ready"; service?: string; subject?: string }
  | { type: "joined"; eventId: string }
  | { type: "left"; eventId: string }
  | { type: "message"; message: Message }
  | { type: "error"; code: string; message: string; eventId?: string };

function mergeMessages(...groups: Message[][]): Message[] {
  const byId = new Map<string, Message>();
  for (const group of groups) for (const message of group) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.at.localeCompare(b.at));
}

function websocketUrl(): string {
  const url = new URL("/api/chat/ws", window.location.href);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}

export default function ChatPanel({ event }: { event: SquadEvent }) {
  const me = useMe();
  const { db, user, sendMessage } = useStore();
  const [text, setText] = useState("");
  const [liveMessages, setLiveMessages] = useState<Message[]>([]);
  const [socketStatus, setSocketStatus] = useState<SocketStatus>("connecting");
  const [socketError, setSocketError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(true);
  const endRef = useRef<HTMLDivElement>(null);

  const storedMessages = useMemo(
    () => db.messages.filter((message) => message.eventId === event.id),
    [db.messages, event.id],
  );
  const messages = useMemo(
    () => mergeMessages(storedMessages, liveMessages),
    [storedMessages, liveMessages],
  );

  useEffect(() => {
    let disposed = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let socket: WebSocket | null = null;
    let retryAttempt = 0;
    let historyRequest = 0;

    const scheduleReconnect = () => {
      if (disposed || retryTimer) return;
      const delay = Math.min(1000 * 2 ** retryAttempt, 10000);
      retryAttempt += 1;
      retryTimer = setTimeout(() => {
        retryTimer = undefined;
        connect();
      }, delay);
    };

    const connect = () => {
      if (disposed) return;
      setSocketStatus(retryAttempt === 0 ? "connecting" : "reconnecting");
      setSocketError("");
      try {
        socket = new WebSocket(websocketUrl());
      } catch {
        scheduleReconnect();
        return;
      }

      socket.addEventListener("open", () => {
        if (!disposed) setSocketStatus("connected");
      });

      socket.addEventListener("message", (eventMessage) => {
        if (disposed || typeof eventMessage.data !== "string") return;
        let frame: ServerFrame;
        try {
          frame = JSON.parse(eventMessage.data) as ServerFrame;
        } catch {
          return;
        }

        if (frame.type === "ready") {
          // The browser automatically includes the same-origin login cookie.
          socket?.send(JSON.stringify({ type: "join", eventId: event.id }));
        } else if (frame.type === "joined" && frame.eventId === event.id) {
          const requestId = ++historyRequest;
          setHistoryLoading(true);
          // Load history only after joined; live pushes during this request are
          // merged by id so the history/live boundary cannot create duplicates.
          void getMessages(event.id)
            .then((history) => {
              if (!disposed && requestId === historyRequest) {
                setLiveMessages((current) => mergeMessages(current, history));
              }
            })
            .catch((error: unknown) => {
              if (!disposed) setSocketError(error instanceof Error ? error.message : "Couldn't load chat history.");
            })
            .finally(() => {
              if (!disposed && requestId === historyRequest) setHistoryLoading(false);
            });
        } else if (frame.type === "message" && frame.message?.eventId === event.id) {
          setLiveMessages((current) => mergeMessages(current, [frame.message]));
        } else if (frame.type === "error") {
          setSocketError(frame.message || "The chat connection reported an error.");
          if (frame.code === "not_found" && frame.eventId === event.id) setSocketStatus("error");
        }
      });

      socket.addEventListener("close", () => {
        if (disposed) return;
        setSocketStatus("reconnecting");
        scheduleReconnect();
      });
      socket.addEventListener("error", () => {
        if (!disposed) setSocketStatus("reconnecting");
        socket?.close();
      });
    };

    connect();
    return () => {
      disposed = true;
      historyRequest += 1;
      if (retryTimer) clearTimeout(retryTimer);
      socket?.close(1000, "Chat panel closed");
    };
  }, [event.id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages.length]);

  function submit(e: FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    // Message writes stay on the existing REST endpoint.
    void sendMessage(event.id, body);
    setText("");
  }

  function shareStatus() {
    const top = rankSuggestions(event.suggestions)[0];
    const slot = rankSlots(event.slots)[0];
    const when = slot ? `${fmtDay(slot.start)} ${fmtTime(slot.start)}` : "TBD";
    void sendMessage(event.id, `📊 Vote check: ${top ? `${top.title} is leading with ${top.likes.length} 👍` : "no ideas yet"}, best time ${when}.`);
  }

  let lastDay = "";
  const statusLabel: Record<SocketStatus, string> = {
    connecting: "Connecting…",
    connected: "Live",
    reconnecting: "Reconnecting…",
    error: "Chat unavailable",
  };

  return (
    <div className="chat">
      <div className="chat__connection" role="status" aria-live="polite">
        <span className={`chat__connection-dot chat__connection-dot--${socketStatus}`} />
        <span>{statusLabel[socketStatus]}</span>
        {historyLoading && <span className="chat__history-state">Loading history…</span>}
      </div>
      {socketError && <p className="chat__error" role="alert">{socketError}</p>}
      <div className="chat__log" role="log" aria-live="polite" aria-label="Messages">
        {messages.length === 0 && !historyLoading && <p className="empty center">No messages yet. Say hi 👋</p>}
        {messages.map((m) => {
          const day = fmtDay(m.at);
          const showDay = day !== lastDay;
          lastDay = day;
          if (m.userId === "system") {
            return (
              <div key={m.id}>
                {showDay && <p className="chat__day">{day}</p>}
                <p className="chat__system">{m.text}</p>
              </div>
            );
          }
          const author = user(m.userId);
          const mine = m.userId === me.id;
          return (
            <div key={m.id}>
              {showDay && <p className="chat__day">{day}</p>}
              <div className={`msg${mine ? " msg--mine" : ""}`}>
                {!mine && <Avatar user={author} size={32} />}
                <div className="msg__bubble">
                  {!mine && <span className="msg__name">{author?.firstName ?? "Squad member"}</span>}
                  <span className="msg__text">{m.text}</span>
                  <time className="msg__time" dateTime={m.at}>{fmtTime(m.at)}</time>
                </div>
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>
      <div className="chat__quick">
        {event.status === "voting" && <button type="button" className="chip" onClick={shareStatus}>📊 Share vote status</button>}
        {["I'm in! 🙌", "Running late", "Who's driving?"].map((q) => (
          <button key={q} type="button" className="chip" onClick={() => void sendMessage(event.id, q)}>{q}</button>
        ))}
      </div>
      <form className="chat__form" onSubmit={submit}>
        <label htmlFor={`chat-input-${event.id}`} className="sr-only">Message</label>
        <input
          id={`chat-input-${event.id}`}
          value={text}
          maxLength={500}
          autoComplete="off"
          placeholder={`Message ${event.title}`}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="btn btn--primary btn--auto" disabled={!text.trim()}>Send</button>
      </form>
    </div>
  );
}
