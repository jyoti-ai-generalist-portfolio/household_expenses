'use client';
// app/assistant/page.jsx
// Full-page mobile-first AI Assistant. Shares conversation state with the floating widget (ChatProvider).
// Household administrators also get a clean tab to inspect the Admin AI Usage Dashboard.

import { useState } from 'react';
import { MessageSquare, BarChart3 } from 'lucide-react';
import { useSession } from '@/components/AppShell';
import ChatPanel from '@/components/chat/ChatPanel';
import AiUsageDashboard from '@/components/chat/AiUsageDashboard';
import '@/app/chat.css';

export default function AssistantPage() {
  const session = useSession();
  const isAdmin = Boolean(session?.isAdmin);
  const [view, setView] = useState('chat');

  return (
    <div className={`chat-page${view === 'usage' ? ' chat-page-usage' : ''}`}>
      {isAdmin && (
        <div className="chat-mode-tabs" role="tablist" aria-label="Assistant views">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'chat'}
            className={`chat-mode-tab${view === 'chat' ? ' is-active' : ''}`}
            onClick={() => setView('chat')}
          >
            <MessageSquare size={16} aria-hidden="true" />
            <span>Assistant</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'usage'}
            className={`chat-mode-tab${view === 'usage' ? ' is-active' : ''}`}
            onClick={() => setView('usage')}
          >
            <BarChart3 size={16} aria-hidden="true" />
            <span>AI Usage (Admin)</span>
          </button>
        </div>
      )}

      {view === 'usage' && isAdmin ? (
        <AiUsageDashboard />
      ) : (
        <ChatPanel variant="page" />
      )}
    </div>
  );
}
