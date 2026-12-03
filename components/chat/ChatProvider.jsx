'use client';
// Holds the conversation in React state. Mounted once inside AppShell, so the chat survives
// route changes (floating widget -> /assistant page share one conversation).
// Messages are kept in memory only: nothing financial is written to browser storage.

import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';

const ChatContext = createContext(null);

export function useChat() {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error('useChat must be used inside <ChatProvider> (mounted in AppShell).');
  return ctx;
}

const HISTORY_TURNS = 6;

export function ChatProvider({ children }) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const messagesRef = useRef([]);
  const loadingRef = useRef(false);
  const abortRef = useRef(null);
  const idRef = useRef(0);

  const commit = useCallback((next) => { messagesRef.current = next; setMessages(next); }, []);

  const send = useCallback(async (text) => {
    const message = String(text ?? '').trim();
    if (!message || loadingRef.current) return false;

    const history = messagesRef.current
      .filter((m) => !m.error)
      .slice(-HISTORY_TURNS)
      .map(({ role, content }) => ({ role, content }));

    commit([...messagesRef.current, { id: ++idRef.current, role: 'user', content: message }]);
    loadingRef.current = true; setLoading(true);

    const controller = new AbortController();
    abortRef.current = controller;
    const timer = setTimeout(() => controller.abort(), 45000);

    let reply;
    try {
      const res = await fetch('/api/v1/chat', {
        method: 'POST', cache: 'no-store', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, history }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        reply = { role: 'assistant', content: body.answer || 'I could not produce an answer.', meta: { routeUsed: body.routeUsed, modelUsed: body.modelUsed, failover: body.failover }, snapshot: body.dataSnapshot || null };
      } else {
        const content = res.status === 401 ? 'Your session has expired. Please sign in again.'
          : res.status === 403 ? 'This account is not on the household allowlist.'
          : body.error || 'Something went wrong. Please try again.';
        reply = { role: 'assistant', content, error: true };
      }
    } catch (e) {
      reply = { role: 'assistant', error: true, content: e?.name === 'AbortError' ? 'That took too long. Please try again.' : 'Could not reach the server. Check your connection and try again.' };
    } finally {
      clearTimeout(timer);
      abortRef.current = null;
    }
    if (controller.cleared) return false; // conversation was cleared while this request was in flight
    commit([...messagesRef.current, { id: ++idRef.current, ...reply }]);
    loadingRef.current = false; setLoading(false);
    return true;
  }, [commit]);

  const clear = useCallback(() => {
    if (abortRef.current) { abortRef.current.cleared = true; abortRef.current.abort(); }
    loadingRef.current = false; setLoading(false);
    commit([]);
  }, [commit]);

  const value = useMemo(() => ({ messages, loading, send, clear, open, setOpen }), [messages, loading, send, clear, open]);
  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}
