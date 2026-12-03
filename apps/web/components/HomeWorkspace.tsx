'use client';

import { createContext, useContext, useState } from 'react';
import dynamic from 'next/dynamic';
import type { Persona } from '../lib/conversations';
import Landing from './Landing';
import ChatWorkspaceLoading from './chat/ChatWorkspaceLoading';

const LoadingPersonaContext = createContext<Persona>('coding');

function DynamicChatFallback() {
  const persona = useContext(LoadingPersonaContext);
  return <ChatWorkspaceLoading persona={persona} />;
}

const ChatWorkspace = dynamic(() => import('./chat/ChatWorkspace'), {
  loading: () => <DynamicChatFallback />,
});

/** Client workspace switcher between the public landing view and interactive AI chat modes. */
export default function HomeWorkspace() {
  const [persona, setPersona] = useState<Persona | null>(null);
  return persona ? (
    <LoadingPersonaContext.Provider value={persona}>
      <ChatWorkspace key={persona} initialPersona={persona} onBack={() => setPersona(null)} />
    </LoadingPersonaContext.Provider>
  ) : (
    <Landing onSelectPersona={setPersona} />
  );
}
