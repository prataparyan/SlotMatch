import { useEffect, useEffectEvent, useState } from 'react';
import { io } from 'socket.io-client';
import type { Session, LiveInterview } from '../shared.ts';
import { clock } from './data.ts';

export function liveLabel(state: LiveInterview) {
  if (state.phase === 'running') return 'In progress';
  if (state.phase === 'completed') return 'Completed';
  if (state.delay) return state.delay + ' min late' + (state.checkedIn ? ' · Checked in' : '');
  return state.checkedIn ? 'Checked in' : 'Scheduled';
}

type StudentSession = Extract<Session, { role: 'STUDENT' }>;
function entries({ student }: StudentSession) {
  return 'placements' in student
    ? student.placements
    : [{ ...student, company: student.drive, id: student.id, date: null }];
}

export function studentUpdate(before: StudentSession, after: StudentSession) {
  const prior = new Map(entries(before).map((p) => [p.id, p]));
  const current = entries(after);
  for (const p of current) {
    const old = prior.get(p.id);
    const time = p.slot ? clock(p.slot.time) + (p.date ? ' on ' + p.date : '') : '';
    if (!old?.slot && p.slot) {
      return (
        p.company +
        (old && (!('status' in old) || old.status === 'WAITLISTED')
          ? ' · A slot opened up! Your interview is at '
          : ' · Interview scheduled for ') +
        time
      );
    }
    if (old?.slot && !p.slot)
      return p.company + ' · Your previous appointment is no longer scheduled.';
    if (
      p.slot &&
      (old?.slot?.time !== p.slot.time || old.slot.mentor !== p.slot.mentor || old.date !== p.date)
    )
      return p.company + ' · Interview updated to ' + time + ' with ' + p.slot.mentor + '.';
    if (p.live && old?.live?.liveId !== p.live.liveId) return p.company + ' · ' + liveLabel(p.live);
    if (
      !old ||
      old.topic !== p.topic ||
      old.drive !== p.drive ||
      ('status' in p && 'status' in old && p.status !== old.status)
    )
      return p.company + ' · Placement updated.';
  }
  if (prior.size > current.length) return 'A placement drive has been removed.';
  return '';
}

// Events carry no student data. Pull the authenticated view after reconnecting
// too, so a missed event during sleep or a network outage is harmless.
export function useLiveUpdates(identity: string, refresh: () => Promise<void>) {
  const [online, setOnline] = useState(false);
  const sync = useEffectEvent(refresh);
  useEffect(() => {
    if (!identity) {
      setOnline(false);
      return;
    }
    const socket = io({ path: '/api/live', transports: ['websocket'], autoConnect: false });
    let stopped = false,
      running = false,
      pending = false;
    let reconnect: ReturnType<typeof setTimeout> | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let backoff = 500;
    const request = async () => {
      if (stopped) return;
      if (running) {
        pending = true;
        return;
      }
      running = true;
      clearTimeout(retry);
      try {
        await sync();
        if (!stopped) setOnline(socket.connected);
      } catch {
        if (!stopped) {
          setOnline(false);
          retry = setTimeout(request, 5000);
        }
      } finally {
        running = false;
        if (pending) {
          pending = false;
          void request();
        }
      }
    };
    const lost = () => {
      setOnline(false);
      if (socket.active || stopped) return;
      // A password change rotates the cookie and closes the old connection.
      clearTimeout(reconnect);
      reconnect = setTimeout(() => {
        void request();
        socket.connect();
      }, backoff);
      backoff = Math.min(15000, backoff * 2);
    };
    socket.on('connect', () => {
      backoff = 500;
      clearTimeout(reconnect);
      void request();
    });
    socket.on('schedule:changed', request);
    socket.on('interview:changed', request);
    socket.on('disconnect', lost);
    socket.on('connect_error', lost);
    socket.connect();
    const visible = () => {
      if (!document.hidden) void request();
    };
    const fallback = setInterval(() => {
      if (!socket.connected) visible();
    }, 15000);
    window.addEventListener('focus', visible);
    document.addEventListener('visibilitychange', visible);
    return () => {
      stopped = true;
      clearTimeout(reconnect);
      clearTimeout(retry);
      clearInterval(fallback);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('focus', visible);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [identity]);
  return online;
}
