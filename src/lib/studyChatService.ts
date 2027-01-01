/**
 * FocusFlow & Finance — Real-Time Firestore Study Chat & DM Service
 *
 * Provides instant real-time messaging for:
 * - Study Squad Group Chats: study_squads/{squadId}/messages
 * - 1-on-1 Direct Messages:  study_dms/{dmRoomId}/messages
 *
 * Automatically falls back to localStorage + BroadcastChannel sync when
 * Firestore rules are not yet deployed, offline, or in guest mode so
 * sending a message never hangs or silently disappears.
 */

import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase.ts';
import type {
  StudyChatMessage,
  StudyChatMessageType,
} from '../features/social/squad-types.ts';
import { playMessageNotificationSound } from './sound.ts';

export type ChatChannelKind = 'squad' | 'dm';

export interface ChatChannelRef {
  kind: ChatChannelKind;
  /** Squad ID (for kind === 'squad') or sorted `uidA__uidB` (for kind === 'dm') */
  id: string;
  /** Shared squad ID authorizing a DM channel under Firestore rules */
  squadId?: string;
}

const STUDY_CHAT_RATE_LIMIT_MAX = 8;
const STUDY_CHAT_RATE_LIMIT_WINDOW_MS = 15_000;
const STUDY_CHAT_RATE_LIMIT_KEY_PREFIX = 'ff_study_chat_rate_v1:';
const senderRateHistory = new Map<string, number[]>();

function loadPersistedRateHistory(senderId: string): number[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${STUDY_CHAT_RATE_LIMIT_KEY_PREFIX}${senderId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)) : [];
  } catch {
    return [];
  }
}

function persistRateHistory(senderId: string, timestamps: number[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (timestamps.length === 0) {
      localStorage.removeItem(`${STUDY_CHAT_RATE_LIMIT_KEY_PREFIX}${senderId}`);
    } else {
      localStorage.setItem(`${STUDY_CHAT_RATE_LIMIT_KEY_PREFIX}${senderId}`, JSON.stringify(timestamps));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function checkAndRecordStudyChatRateLimit(senderId: string, now = Date.now()): void {
  const inMemory = senderRateHistory.get(senderId);
  const prev = inMemory && inMemory.length > 0 ? inMemory : loadPersistedRateHistory(senderId);
  const recent = prev.filter((ts) => now - ts < STUDY_CHAT_RATE_LIMIT_WINDOW_MS);
  if (recent.length >= STUDY_CHAT_RATE_LIMIT_MAX) {
    senderRateHistory.set(senderId, recent);
    persistRateHistory(senderId, recent);
    throw new Error('Rate limit exceeded. Please wait a few seconds before sending more messages.');
  }
  recent.push(now);
  senderRateHistory.set(senderId, recent);
  persistRateHistory(senderId, recent);
}

export function mergeAuthoritativeWithUnsyncedLocal(
  remoteMessages: readonly StudyChatMessage[],
  localMessages: readonly StudyChatMessage[]
): StudyChatMessage[] {
  const remoteIds = new Set(remoteMessages.map((m) => m.id));
  const unsyncedLocal = localMessages.filter(
    (m) =>
      m &&
      m.id &&
      !remoteIds.has(m.id) &&
      (m.syncStatus === 'pending' || m.syncStatus === 'failed')
  );
  return [...remoteMessages, ...unsyncedLocal].sort((a, b) => a.createdAt - b.createdAt);
}

export interface TypingUser {
  uid: string;
  displayName: string;
  updatedAt: number;
}

const LOCAL_CHAT_PREFIX = 'ff_study_chat_v2_';
const LAST_READ_PREFIX = 'ff_chat_last_read_v1_';
const CHAT_BROADCAST_CHANNEL = 'ff_study_chat_sync_v2';

let currentChatSyncWarning: string | null = null;
const chatSyncWarningListeners = new Set<(warning: string | null) => void>();

function notifyChatSyncWarning(warning: string | null) {
  if (currentChatSyncWarning === warning) return;
  currentChatSyncWarning = warning;
  chatSyncWarningListeners.forEach((cb) => {
    try {
      cb(warning);
    } catch {
      // ignore listener errors
    }
  });
}

function isFirestorePermissionError(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  return Boolean(
    e &&
      (e.code === 'permission-denied' ||
        (typeof e.message === 'string' && /permission[-_\s]?denied|missing or insufficient permissions/i.test(e.message)))
  );
}

export function subscribeChatSyncWarning(cb: (warning: string | null) => void): () => void {
  chatSyncWarningListeners.add(cb);
  cb(currentChatSyncWarning);
  return () => {
    chatSyncWarningListeners.delete(cb);
  };
}

export function buildDmRoomId(uidA: string, uidB: string): string {
  return [uidA.trim(), uidB.trim()].sort().join('__');
}

function channelStorageKey(channel: ChatChannelRef): string {
  return `${LOCAL_CHAT_PREFIX}${channel.kind}_${channel.id}`;
}

function readLocalMessages(channel: ChatChannelRef): StudyChatMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(channelStorageKey(channel));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StudyChatMessage[]) : [];
  } catch {
    return [];
  }
}

function writeLocalMessages(channel: ChatChannelRef, messages: StudyChatMessage[]): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = messages.slice(-100);
    window.localStorage.setItem(channelStorageKey(channel), JSON.stringify(trimmed));
    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel(CHAT_BROADCAST_CHANNEL);
      bc.postMessage({ key: channelStorageKey(channel), messages: trimmed });
      bc.close();
    }
  } catch {
    // ignore storage quota errors
  }
}

function mergeMessages(
  remote: StudyChatMessage[],
  local: StudyChatMessage[]
): StudyChatMessage[] {
  const map = new Map<string, StudyChatMessage>();
  for (const m of local) {
    if (m?.id) map.set(m.id, m);
  }
  for (const m of remote) {
    if (m?.id) map.set(m.id, m);
  }
  return Array.from(map.values())
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
    .slice(-100);
}

function getFirestoreMessagesCollection(channel: ChatChannelRef) {
  if (channel.kind === 'squad') {
    return collection(db, 'study_squads', channel.id, 'messages');
  }
  return collection(db, 'study_dms', channel.id, 'messages');
}

function getFirestoreTypingCollection(channel: ChatChannelRef) {
  if (channel.kind === 'squad') {
    return collection(db, 'study_squads', channel.id, 'typing');
  }
  return collection(db, 'study_dms', channel.id, 'typing');
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

export function subscribeStudyChatMessages(
  channel: ChatChannelRef,
  onUpdate: (messages: StudyChatMessage[]) => void,
  options?: { isAuthenticated?: boolean }
): Unsubscribe {
  let latestRemote: StudyChatMessage[] = [];
  let latestLocal: StudyChatMessage[] = readLocalMessages(channel);
  let active = true;

  const emit = () => {
    if (!active) return;
    onUpdate(mergeMessages(latestRemote, latestLocal));
  };

  // Emit cached local messages immediately for zero-flash UX
  emit();

  // Cross-tab local sync listener
  let bc: BroadcastChannel | null = null;
  if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
    try {
      bc = new BroadcastChannel(CHAT_BROADCAST_CHANNEL);
      bc.onmessage = (evt) => {
        if (evt.data?.key === channelStorageKey(channel) && Array.isArray(evt.data?.messages)) {
          latestLocal = evt.data.messages;
          emit();
        }
      };
    } catch {
      bc = null;
    }
  }

  let fsUnsub: Unsubscribe | null = null;
  if (options?.isAuthenticated !== false && channel.id) {
    try {
      const q = query(
        getFirestoreMessagesCollection(channel),
        orderBy('createdAt', 'desc'),
        limit(60)
      );
      fsUnsub = onSnapshot(
        q,
        (snap) => {
          notifyChatSyncWarning(null);
          latestRemote = snap.docs
            .map((d) => ({ ...(d.data() as StudyChatMessage), syncStatus: 'synced' as const }))
            .filter((m) => Boolean(m?.id && m?.senderId));
          // Merge authoritative Firestore snapshot with any unsynced local pending/failed messages
          latestLocal = mergeAuthoritativeWithUnsyncedLocal(latestRemote, latestLocal);
          if (typeof window !== 'undefined') {
            try {
              window.localStorage.setItem(channelStorageKey(channel), JSON.stringify(latestLocal));
            } catch {
              // ignore
            }
          }
          emit();
        },
        (err) => {
          if (isFirestorePermissionError(err)) {
            notifyChatSyncWarning(
              'Cloud chat rules not deployed — messages are local-only until Firestore rules are updated.'
            );
          }
          console.warn('[StudyChat] Firestore subscription fallback to local mode:', err?.message || err);
        }
      );
    } catch (err) {
      console.warn('[StudyChat] Unable to subscribe to Firestore chat:', err);
    }
  }

  return () => {
    active = false;
    if (fsUnsub) fsUnsub();
    if (bc) bc.close();
  };
}

export async function sendStudyChatMessage(input: {
  channel: ChatChannelRef;
  senderId: string;
  senderName: string;
  text: string;
  messageType?: StudyChatMessageType;
  deliverOnBreak?: boolean;
  replyToId?: string;
  replyPreview?: { senderName: string; text: string };
  metadata?: StudyChatMessage['metadata'];
  isAuthenticated?: boolean;
}): Promise<StudyChatMessage> {
  const cleanText = input.text.trim().slice(0, 1000);
  if (!cleanText) {
    throw new Error('Message cannot be empty.');
  }

  const now = Date.now();
  checkAndRecordStudyChatRateLimit(input.senderId, now);
  const id = `msg_${now}_${Math.random().toString(36).slice(2, 8)}`;
  const willSyncCloud =
    input.isAuthenticated !== false && Boolean(input.senderId) && !input.senderId.startsWith('usr_guest');

  const cloudMsg: StudyChatMessage = stripUndefined({
    id,
    roomId: `${input.channel.kind}_${input.channel.id}`,
    squadId: input.channel.kind === 'squad' ? input.channel.id : undefined,
    senderId: input.senderId,
    senderName: (input.senderName || 'Student').trim().slice(0, 64),
    text: cleanText,
    messageType: input.messageType || 'text',
    deliverOnBreak: Boolean(input.deliverOnBreak),
    metadata: input.metadata ? stripUndefined(input.metadata as Record<string, unknown>) : undefined,
    replyToId: input.replyToId || undefined,
    replyPreview: input.replyPreview
      ? {
          senderName: input.replyPreview.senderName.slice(0, 48),
          text: input.replyPreview.text.slice(0, 140),
        }
      : undefined,
    reactionCounts: {},
    reactionUsers: {},
    createdAt: now,
  } as Record<string, unknown>) as unknown as StudyChatMessage;

  const localMsg: StudyChatMessage = {
    ...cloudMsg,
    syncStatus: willSyncCloud ? 'pending' : 'synced',
  };

  // Persist locally immediately so UI is instant even offline
  const existingLocal = readLocalMessages(input.channel);
  writeLocalMessages(input.channel, [...existingLocal.filter((m) => m.id !== localMsg.id), localMsg]);

  // Persist to Firestore if authenticated
  if (willSyncCloud) {
    try {
      if (input.channel.kind === 'dm' && input.channel.squadId) {
        const parts = input.channel.id.split('__');
        if (parts.length === 2) {
          await setDoc(
            doc(db, 'study_dms', input.channel.id),
            {
              participantUids: parts,
              squadId: input.channel.squadId,
              createdAt: new Date(now).toISOString(),
              updatedAt: new Date(now).toISOString(),
            },
            { merge: true }
          );
        }
      }
      const msgRef = doc(getFirestoreMessagesCollection(input.channel), id);
      await setDoc(msgRef, cloudMsg);
      const syncedList = readLocalMessages(input.channel).map((m) =>
        m.id === id ? { ...m, syncStatus: 'synced' as const, syncError: undefined } : m
      );
      writeLocalMessages(input.channel, syncedList);
      notifyChatSyncWarning(null);
      return { ...cloudMsg, syncStatus: 'synced' };
    } catch (err: any) {
      const errText = err instanceof Error ? err.message : 'Failed to sync message to cloud';
      const failedList = readLocalMessages(input.channel).map((m) =>
        m.id === id ? { ...m, syncStatus: 'failed' as const, syncError: errText } : m
      );
      writeLocalMessages(input.channel, failedList);
      if (isFirestorePermissionError(err)) {
        notifyChatSyncWarning(
          'Cloud chat rules not deployed — message saved locally only (not visible on other devices).'
        );
      }
      console.warn('[StudyChat] Firestore message write marked failed in local storage:', err);
      return { ...cloudMsg, syncStatus: 'failed', syncError: errText };
    }
  }

  return localMsg;
}

export async function retryFailedStudyChatMessage(
  channel: ChatChannelRef,
  messageId: string
): Promise<StudyChatMessage | null> {
  const local = readLocalMessages(channel);
  const target = local.find((m) => m.id === messageId);
  if (!target) return null;
  const { syncStatus: _s, syncError: _e, ...cleanMsg } = target;
  const msgRef = doc(getFirestoreMessagesCollection(channel), messageId);
  await setDoc(msgRef, stripUndefined(cleanMsg as Record<string, unknown>));
  const updatedList = readLocalMessages(channel).map((m) =>
    m.id === messageId ? { ...m, syncStatus: 'synced' as const, syncError: undefined } : m
  );
  writeLocalMessages(channel, updatedList);
  notifyChatSyncWarning(null);
  return { ...(cleanMsg as StudyChatMessage), syncStatus: 'synced' };
}

export async function toggleStudyChatReaction(input: {
  channel: ChatChannelRef;
  message: StudyChatMessage;
  emoji: string;
  userId: string;
  isAuthenticated?: boolean;
}): Promise<StudyChatMessage> {
  const { channel, message, emoji, userId } = input;
  const prevUsersMap: Record<string, string[]> = { ...(message.reactionUsers || {}) };
  const currentList = Array.isArray(prevUsersMap[emoji]) ? [...prevUsersMap[emoji]] : [];
  const hasReacted = currentList.includes(userId);
  const nextList = hasReacted
    ? currentList.filter((u) => u !== userId)
    : [...currentList, userId];

  prevUsersMap[emoji] = nextList;
  const nextCounts: Record<string, number> = { ...(message.reactionCounts || {}) };
  nextCounts[emoji] = nextList.length;

  const updated: StudyChatMessage = {
    ...message,
    reactionUsers: prevUsersMap,
    reactionCounts: nextCounts,
    updatedAt: Date.now(),
  };

  // Update local immediately
  const local = readLocalMessages(channel);
  writeLocalMessages(
    channel,
    local.map((m) => (m.id === updated.id ? updated : m))
  );

  // Sync to Firestore
  if (input.isAuthenticated !== false && userId && !userId.startsWith('usr_guest')) {
    try {
      const msgRef = doc(getFirestoreMessagesCollection(channel), message.id);
      await updateDoc(msgRef, {
        reactionCounts: nextCounts,
        reactionUsers: prevUsersMap,
        updatedAt: updated.updatedAt,
      });
    } catch (err) {
      console.warn('[StudyChat] Reaction sync fell back to local storage:', err);
    }
  }

  return updated;
}

export async function deleteStudyChatMessage(input: {
  channel: ChatChannelRef;
  messageId: string;
  userId: string;
  isAuthenticated?: boolean;
}): Promise<void> {
  const { channel, messageId, userId } = input;
  // Remove locally immediately for instant UX
  const local = readLocalMessages(channel);
  writeLocalMessages(
    channel,
    local.filter((m) => m.id !== messageId)
  );

  if (input.isAuthenticated !== false && userId && !userId.startsWith('usr_guest')) {
    const msgRef = doc(getFirestoreMessagesCollection(channel), messageId);
    try {
      await deleteDoc(msgRef);
      notifyChatSyncWarning(null);
    } catch (err) {
      // Fallback to soft-delete if delete rule isn't deployed yet
      try {
        await updateDoc(msgRef, { deletedAt: Date.now(), updatedAt: Date.now() });
      } catch {
        if (isFirestorePermissionError(err)) {
          notifyChatSyncWarning(
            'Deploy updated Firestore rules so deleted messages sync for everyone.'
          );
        }
        console.warn('[StudyChat] Delete message fell back to local storage:', err);
      }
    }
  }
}

export async function clearStudyChat(input: {
  channel: ChatChannelRef;
  userId: string;
  isAuthenticated?: boolean;
}): Promise<{ deletedCount: number; cloudSynced: boolean }> {
  const { channel, userId } = input;
  // Clear locally immediately
  writeLocalMessages(channel, []);

  if (input.isAuthenticated === false || !userId || userId.startsWith('usr_guest')) {
    return { deletedCount: 0, cloudSynced: false };
  }

  try {
    const snap = await getDocs(getFirestoreMessagesCollection(channel));
    const docs = snap.docs;
    const CHUNK = 450;
    for (let i = 0; i < docs.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const d of docs.slice(i, i + CHUNK)) {
        batch.delete(d.ref);
      }
      await batch.commit();
    }
    notifyChatSyncWarning(null);
    return { deletedCount: docs.length, cloudSynced: true };
  } catch (err) {
    if (isFirestorePermissionError(err)) {
      notifyChatSyncWarning(
        'Deploy updated Firestore rules (`firebase deploy --only firestore:rules`) so Clear Chat removes messages for both users.'
      );
    }
    console.warn('[StudyChat] Clear chat failed on Firestore:', err);
    return { deletedCount: 0, cloudSynced: false };
  }
}

export async function setStudyChatTyping(input: {
  channel: ChatChannelRef;
  uid: string;
  displayName: string;
  isTyping: boolean;
  isAuthenticated?: boolean;
}): Promise<void> {
  if (input.isAuthenticated === false || !input.uid || input.uid.startsWith('usr_guest')) return;
  try {
    const typingRef = doc(getFirestoreTypingCollection(input.channel), input.uid);
    await setDoc(typingRef, {
      uid: input.uid,
      displayName: (input.displayName || 'Student').slice(0, 48),
      updatedAt: input.isTyping ? Date.now() : 0,
    });
  } catch {
    // non-fatal best-effort typing indicator
  }
}

export function subscribeStudyChatTyping(
  channel: ChatChannelRef,
  currentUid: string,
  onUpdate: (typingUsers: TypingUser[]) => void,
  options?: { isAuthenticated?: boolean }
): Unsubscribe {
  if (options?.isAuthenticated === false || !channel.id) {
    onUpdate([]);
    return () => {};
  }
  let latestDocs: TypingUser[] = [];
  let lastKey = '';

  const emitActive = () => {
    const now = Date.now();
    const active = latestDocs.filter(
      (u) =>
        u?.uid &&
        u.uid !== currentUid &&
        typeof u.updatedAt === 'number' &&
        now - u.updatedAt < 5000
    );
    const nextKey = active.map((u) => u.uid).join(',');
    if (nextKey !== lastKey) {
      lastKey = nextKey;
      onUpdate(active);
    }
  };

  const expiryTimer =
    typeof window !== 'undefined' ? window.setInterval(emitActive, 1500) : null;

  try {
    const fsUnsub = onSnapshot(
      getFirestoreTypingCollection(channel),
      (snap) => {
        latestDocs = snap.docs.map((d) => d.data() as TypingUser);
        emitActive();
      },
      () => {
        latestDocs = [];
        lastKey = '';
        onUpdate([]);
      }
    );
    return () => {
      if (expiryTimer !== null) window.clearInterval(expiryTimer);
      fsUnsub();
    };
  } catch {
    if (expiryTimer !== null) window.clearInterval(expiryTimer);
    onUpdate([]);
    return () => {};
  }
}

export function getLastReadTimestamp(uid: string, channel: ChatChannelRef): number {
  if (typeof window === 'undefined' || !uid) return 0;
  try {
    const val = window.localStorage.getItem(`${LAST_READ_PREFIX}${uid}_${channel.kind}_${channel.id}`);
    return val ? Number(val) || 0 : 0;
  } catch {
    return 0;
  }
}

export function markChatRoomRead(uid: string, channel: ChatChannelRef, timestamp = Date.now()): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.setItem(
      `${LAST_READ_PREFIX}${uid}_${channel.kind}_${channel.id}`,
      String(timestamp)
    );
  } catch {
    // ignore
  }
}

const CHAT_MUTE_STORAGE_PREFIX = 'ff_chat_sound_muted_v1_';
const CHAT_MUTE_EVENT = 'ff:chat-mute-changed';
const CHAT_SESSION_START_MS = Date.now();
const seenIncomingMessageIds = new Set<string>();

function chatMuteStorageKey(uid?: string | null): string {
  return `${CHAT_MUTE_STORAGE_PREFIX}${uid?.trim() || 'guest'}`;
}

export function isChatSoundMuted(uid?: string | null): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(chatMuteStorageKey(uid)) === '1';
  } catch {
    return false;
  }
}

export function setChatSoundMuted(uid: string | null | undefined, muted: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    const key = chatMuteStorageKey(uid);
    if (muted) {
      window.localStorage.setItem(key, '1');
    } else {
      window.localStorage.removeItem(key);
    }
    window.dispatchEvent(
      new CustomEvent(CHAT_MUTE_EVENT, {
        detail: { key, muted },
      })
    );
  } catch {
    // ignore storage errors
  }
}

export function subscribeChatSoundMute(
  uid: string | null | undefined,
  onChange: (muted: boolean) => void
): () => void {
  onChange(isChatSoundMuted(uid));
  if (typeof window === 'undefined') return () => {};

  const targetKey = chatMuteStorageKey(uid);
  const handleCustom = (evt: Event) => {
    const detail = (evt as CustomEvent<{ key?: string; muted?: boolean }>).detail;
    if (detail?.key === targetKey && typeof detail.muted === 'boolean') {
      onChange(detail.muted);
    }
  };
  const handleStorage = (evt: StorageEvent) => {
    if (evt.key === null || evt.key === targetKey) {
      onChange(isChatSoundMuted(uid));
    }
  };

  window.addEventListener(CHAT_MUTE_EVENT, handleCustom);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(CHAT_MUTE_EVENT, handleCustom);
    window.removeEventListener('storage', handleStorage);
  };
}

/**
 * Plays a chat notification chime once per newly arrived incoming message
 * (ignoring initial history loads, own messages, and muted state).
 */
export function notifyIncomingChatMessages(params: {
  messages: StudyChatMessage[];
  currentUid: string;
  soundEnabled?: boolean;
  soundVolume?: number;
}): boolean {
  const { messages, currentUid, soundEnabled = true, soundVolume = 70 } = params;
  if (!messages.length) return false;

  let shouldChime = false;
  for (const msg of messages) {
    if (!msg?.id) continue;
    if (seenIncomingMessageIds.has(msg.id)) continue;
    seenIncomingMessageIds.add(msg.id);
    if (seenIncomingMessageIds.size > 500) {
      const oldest = seenIncomingMessageIds.values().next().value;
      if (oldest) seenIncomingMessageIds.delete(oldest);
    }
    if (
      currentUid &&
      msg.senderId !== currentUid &&
      (msg.createdAt || 0) >= CHAT_SESSION_START_MS - 2000
    ) {
      shouldChime = true;
    }
  }

  if (!shouldChime) return false;
  if (soundEnabled === false || isChatSoundMuted(currentUid)) return false;

  playMessageNotificationSound(true, soundVolume);
  return true;
}
