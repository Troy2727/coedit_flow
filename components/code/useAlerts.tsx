'use client';

import { useEffect, useRef, type RefObject } from 'react';
import { toast } from 'sonner';
import { addAlert, addedAlerts, alertsIn, AWAY_WORTH_TELLING, PASTE_WORTH_TELLING } from '@/lib/codeAlerts';
import type { CodeConnection, CodeState } from '@/lib/codeConnection';
import { alertText } from '@/lib/replay';
import Avatar from '../Avatar';

/**
 * Guests who can type tell the host when they paste code or leave the page for a while.
 * The host sees each one come in. The host's own pastes and time away aren't told.
 * Uses of the AI assistant are saved by the assistant itself (see AiAssistant.tsx).
 */
export function useAlerts(connection: CodeConnection, { me, role, people, ready }: CodeState, canType: boolean, editor: RefObject<HTMLElement | null>) {
  const everyone = useRef(people);
  everyone.current = people;

  useEffect(() => {
    if (!ready || role !== 'editor' || !canType || !me) return;
    const box = editor.current;
    const onPaste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData('text/plain') ?? '';
      if (text.replace(/\s/g, '').length < PASTE_WORTH_TELLING) return;
      addAlert(connection.doc, { by: me, kind: 'paste', lines: text.trim().split('\n').length });
    };
    let leftAt = 0;
    const onLeave = () => void (leftAt = Date.now());
    const onBack = () => {
      const seconds = leftAt && (Date.now() - leftAt) / 1000;
      leftAt = 0;
      if (seconds >= AWAY_WORTH_TELLING) addAlert(connection.doc, { by: me, kind: 'away', seconds });
    };
    box?.addEventListener('paste', onPaste, true);
    window.addEventListener('blur', onLeave);
    window.addEventListener('focus', onBack);
    return () => {
      box?.removeEventListener('paste', onPaste, true);
      window.removeEventListener('blur', onLeave);
      window.removeEventListener('focus', onBack);
    };
  }, [connection, ready, role, canType, me, editor]);

  useEffect(() => {
    // Watching starts once the session is loaded, so alerts from before don't pop up. The host hears
    // about everything; everyone else only when someone else uses AI, so nobody uses it unseen.
    if (!ready || !me) return;
    const alerts = alertsIn(connection.doc);
    const tell = (event: Parameters<Parameters<typeof alerts.observe>[0]>[0]) => {
      for (const alert of addedAlerts(event)) {
        if (alert.by === me || (role !== 'owner' && alert.kind !== 'ai')) continue;
        const person = everyone.current.find((one) => one.id === alert.by);
        toast(alertText(person?.name ?? 'Someone', alert, true), {
          icon: person && <Avatar color={person.color} />,
          duration: 8000,
        });
      }
    };
    alerts.observe(tell);
    return () => alerts.unobserve(tell);
  }, [connection, ready, role, me]);
}
