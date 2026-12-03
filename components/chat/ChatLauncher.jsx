'use client';
// Always-available assistant: a floating button on every authenticated screen that opens the chat
// as a bottom-right popover (desktop/tablet) or a full-screen sheet (mobile).
// Hidden on /assistant, where the full-page chat is already showing.

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { MessageCircle } from 'lucide-react';
import ChatPanel from './ChatPanel';
import { useChat } from './ChatProvider';
import '@/app/chat.css';

function useIsMobile() {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const on = () => setMobile(mq.matches);
    on(); mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return mobile;
}

export default function ChatLauncher() {
  const { open, setOpen } = useChat();
  const pathname = usePathname();
  const mobile = useIsMobile();
  const fabRef = useRef(null);
  const panelRef = useRef(null);
  const inputRef = useRef(null);
  const wasOpen = useRef(false);
  const onAssistantPage = pathname?.startsWith('/assistant');

  // Close the popover when the person navigates to the full assistant page.
  useEffect(() => { if (onAssistantPage) setOpen(false); }, [onAssistantPage, setOpen]);

  // Mobile sheet: lock page scroll (reuses the Modal's body class) and track the visual viewport
  // so the composer stays above the on-screen keyboard (iOS Safari doesn't resize the layout viewport).
  useEffect(() => {
    if (!open || !mobile) return undefined;
    document.body.classList.add('no-scroll');
    const vv = window.visualViewport;
    const el = panelRef.current;
    const apply = () => { if (vv && el) { el.style.height = `${vv.height}px`; el.style.top = `${vv.offsetTop}px`; } };
    apply();
    vv?.addEventListener('resize', apply); vv?.addEventListener('scroll', apply);
    return () => {
      document.body.classList.remove('no-scroll');
      vv?.removeEventListener('resize', apply); vv?.removeEventListener('scroll', apply);
      if (el) { el.style.height = ''; el.style.top = ''; }
    };
  }, [open, mobile]);

  // Focus handling: focus the input on desktop (not on touch, to avoid popping the keyboard), return focus to the button on close.
  useEffect(() => {
    if (open && !window.matchMedia('(pointer: coarse)').matches) inputRef.current?.focus({ preventScroll: true });
    if (!open && wasOpen.current) fabRef.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);

  if (onAssistantPage) return null;

  return (
    <>
      {open && (
        <div ref={panelRef} className="chat-widget" role="dialog" aria-label="AI assistant" aria-modal={mobile ? 'true' : undefined}
          onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}>
          <ChatPanel variant="widget" onClose={() => setOpen(false)} inputRef={inputRef} />
        </div>
      )}
      {!(open && mobile) && (
        <button ref={fabRef} type="button" className="chat-fab" aria-expanded={open} aria-label={open ? 'Close AI assistant' : 'Open AI assistant'}
          onClick={() => setOpen(!open)}>
          <MessageCircle size={24} aria-hidden="true" />
          <span className="chat-fab-label">Ask AI</span>
        </button>
      )}
    </>
  );
}
