'use client';
// components/chat/ChatProvider.jsx
// Shared in-memory conversation state used by both the floating ChatLauncher and /assistant page.
// Generates an opaque UUID `chatId` per conversation session (reset on clear) so the server can
// log chat-wise usage analytics WITHOUT storing any message text or conversation history.

import { createContext, useCallback, useContext, useRef, useState } from 'react';

const ChatContext = createContext(null);

function createChatId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // RFC4122 v4 fallback for older browsers
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function ChatProvider({ children }) {
  const [chatId, setChatId] = useState(() => createChatId());
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const abortRef = useRef(null);
  const chatIdRef = useRef(chatId);
  const messagesRef = useRef(messages);
  chatIdRef.current = chatId;
  messagesRef.current = messages;

  const clear = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    const nextId = createChatId();
    chatIdRef.current = nextId;
    setChatId(nextId);
    setMessages([]);
    setLoading(false);
  }, []);

  const send = useCallback(async (rawText) => {
    const text = String(rawText || '').trim();
    if (!text || loading) return;

    const currentHistory = messagesRef.current
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && !m.error && typeof m.content === 'string')
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content }));

    const turnNumber = messagesRef.current.filter((m) => m.role === 'user').length + 1;
    const activeChatId = chatIdRef.current;

    const userMsg = {
      id: `${Date.now()}-u`,
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch('/api/v1/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        signal: controller.signal,
        body: JSON.stringify({
          message: text,
          history: currentHistory,
          chatId: activeChatId,
          turnNumber,
        }),
      });

      const body = await res.json().catch(() => ({}));
      if (controller.signal.aborted || chatIdRef.current !== activeChatId) return;

      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: `${Date.now()}-e`,
            role: 'assistant',
            content: body?.error || 'Could not reach the assistant right now. Please try again.',
            error: true,
            createdAt: new Date().toISOString(),
          },
        ]);
        return;
      }

      if (body?.chatId && body.chatId !== chatIdRef.current) {
        chatIdRef.current = body.chatId;
        setChatId(body.chatId);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-a`,
          role: 'assistant',
          content: body.answer || '',
          routeUsed: body.routeUsed || null,
          responseSource: body.responseSource || null,
          modelUsed: body.modelUsed || null,
          intent: body.intent || null,
          tier: body.tier || null,
          failover: body.failover || null,
          dataSnapshot: body.dataSnapshot || null,
          usage: body.usage || null,
          createdAt: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-e`,
          role: 'assistant',
          content: 'Network error while contacting the assistant. Please check your connection and try again.',
          error: true,
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  }, [loading]);

  return (
    <ChatContext.Provider value={{ chatId, messages, loading, send, clear, open, setOpen }}>
      {children}
    </ChatContext.Provider>
  );
}

export function useChat() {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error('useChat must be used within a ChatProvider');
  return ctx;
}
