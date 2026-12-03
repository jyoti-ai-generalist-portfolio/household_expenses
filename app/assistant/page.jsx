'use client';
// Full-page assistant. Shares the same conversation as the floating widget (state lives in ChatProvider).
import ChatPanel from '@/components/chat/ChatPanel';
import '@/app/chat.css';

export default function AssistantPage() {
  return (
    <div className="chat-page">
      <ChatPanel variant="page" />
    </div>
  );
}
