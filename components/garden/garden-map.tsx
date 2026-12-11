'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { Link } from '@/i18n/navigation';
import { Constants } from '@/lib/database.types';
import { createClient } from '@/lib/supabase/client';
import { hasSupabaseEnv } from '@/lib/supabase/env';
import { PUBLIC_COMMENT_COLUMNS, type PublicComment } from '@/lib/supabase/queries';
import { commentCreateSchema } from '@/supabase/functions/_shared/schemas.ts';
import type { GardenTomb } from './types';
import styles from './garden-map.module.css';

type ReactionKind = (typeof Constants.public.Enums.reaction_kind)[number];
type Direction = 'north' | 'south' | 'east' | 'west';
type GridPosition = { x: number; z: number };
type Visitor = GridPosition & {
  visitorId: string;
  direction: Direction;
  tone: number;
  gesture: 'wave' | null;
  expiresAt: number;
};
type Camera = { x: number; y: number; zoom: number };
type ViewportSize = { width: number; height: number };
type MovePayload = {
  visitor_id?: unknown;
  x?: unknown;
  z?: unknown;
  heading?: unknown;
};
type EmotePayload = MovePayload & { emote?: unknown };
type ScreenPoint = { x: number; y: number };
type CommentSnapshot = { tombId: string; items: PublicComment[] };

const REACTIONS = Constants.public.Enums.reaction_kind;
const DIRECTIONS: readonly Direction[] = ['north', 'south', 'east', 'west'];
const TILE_X = 76;
const TILE_Y = 38;
const PADDING = 230;
const ROOM_TOPIC = 'garden:1';
const DIRECTORY_PAGE_SIZE = 40;
const VISITOR_TONES = [styles.visitorToneOne, styles.visitorToneTwo, styles.visitorToneThree, styles.visitorToneFour];

function isDirection(value: unknown): value is Direction {
  return typeof value === 'string' && DIRECTIONS.includes(value as Direction);
}

function isVisitorId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f-]{8,36}$/i.test(value);
}

function visitorTone(id: string): number {
  let value = 0;
  for (const character of id) value = (value + character.charCodeAt(0)) % VISITOR_TONES.length;
  return value;
}

function projectGridPosition(position: GridPosition, bounds: {
  minIsoX: number;
  minIsoY: number;
}): ScreenPoint {
  return {
    x: PADDING + (position.x - position.z - bounds.minIsoX) * TILE_X,
    y: PADDING + (position.x + position.z - bounds.minIsoY) * TILE_Y,
  };
}

function useWorldLayout(tombs: GardenTomb[]) {
  return useMemo(() => {
    const maxX = Math.max(8, ...tombs.map((tomb) => tomb.plot_x)) + 2;
    const maxZ = Math.max(8, ...tombs.map((tomb) => tomb.plot_z)) + 2;
    const minIsoX = -2 - maxZ;
    const maxIsoX = maxX + 2;
    const minIsoY = -4;
    const maxIsoY = maxX + maxZ + 4;
    const bounds = { minIsoX, minIsoY };
    const width = Math.max(1120, PADDING * 2 + (maxIsoX - minIsoX) * TILE_X);
    const height = Math.max(760, PADDING * 2 + (maxIsoY - minIsoY) * TILE_Y);
    const trees: ScreenPoint[] = [];

    for (let x = -1; x <= maxX + 1; x += 5) {
      trees.push(projectGridPosition({ x, z: -2 }, bounds));
      trees.push(projectGridPosition({ x, z: maxZ + 2 }, bounds));
    }
    for (let z = 2; z <= maxZ; z += 5) {
      trees.push(projectGridPosition({ x: -2, z }, bounds));
      trees.push(projectGridPosition({ x: maxX + 2, z }, bounds));
    }

    return {
      width,
      height,
      maxX: Math.max(31, maxX),
      maxZ: Math.max(31, maxZ),
      bounds,
      trees,
      point: (position: GridPosition) => projectGridPosition(position, bounds),
    };
  }, [tombs]);
}

function findSpawn(tombs: GardenTomb[], visitorKey: string): GridPosition {
  const occupied = new Set(tombs.map((tomb) => `${tomb.plot_x}:${tomb.plot_z}`));
  const maxZ = Math.max(31, ...tombs.map((tomb) => tomb.plot_z)) + 2;
  const slotCount = maxZ * 32;
  const start = Number.parseInt(visitorKey.slice(0, 8), 16) % slotCount;
  for (let offset = 0; offset < slotCount; offset += 1) {
    const slot = (start + offset) % slotCount;
    const position = { x: slot % 32, z: Math.floor(slot / 32) };
    if (!occupied.has(`${position.x}:${position.z}`)) return position;
  }
  return { x: 0, z: maxZ };
}

function readMovePayload(payload: MovePayload): Pick<Visitor, 'visitorId' | 'x' | 'z' | 'direction'> | null {
  if (
    !isVisitorId(payload.visitor_id) ||
    typeof payload.x !== 'number' || !Number.isFinite(payload.x) ||
    typeof payload.z !== 'number' || !Number.isFinite(payload.z) ||
    !isDirection(payload.heading)
  ) return null;

  const x = Number(payload.x);
  const z = Number(payload.z);
  if (x < 0 || x > 40 || z < 0 || z > 100000 || !Number.isInteger(x * 10) || !Number.isInteger(z * 10)) return null;
  return {
    visitorId: payload.visitor_id,
    x,
    z,
    direction: payload.heading,
  };
}

function isResponse(value: unknown): value is Response {
  return typeof value === 'object' && value !== null && 'clone' in value && typeof value.clone === 'function';
}

async function readFunctionErrorCode(error: unknown): Promise<string | null> {
  if (typeof error !== 'object' || error === null || !('context' in error)) return null;
  const context = error.context;
  if (!isResponse(context)) return null;
  try {
    const body: unknown = await context.clone().json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    const code = (body as Record<string, unknown>).code;
    return typeof code === 'string' ? code : null;
  } catch {
    return null;
  }
}

export function GardenMap({ tombs: initialTombs, locale }: { tombs: GardenTomb[]; locale: 'en' | 'es' }) {
  const t = useTranslations('Garden');
  const interactions = useTranslations('Interactions');
  const commentsText = useTranslations('Comments');
  const graveText = useTranslations('Grave');
  const router = useRouter();
  const [gardenHidden, setGardenHidden] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [directoryPage, setDirectoryPage] = useState(0);
  const [commentSnapshot, setCommentSnapshot] = useState<CommentSnapshot | null>(null);
  const [note, setNote] = useState('');
  const [noteMessage, setNoteMessage] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [busyAction, setBusyAction] = useState<ReactionKind | 'note' | null>(null);
  const [camera, setCamera] = useState<Camera>({ x: 24, y: 22, zoom: 0.84 });
  const [selfPosition, setSelfPosition] = useState<GridPosition>({ x: 0, z: 0 });
  const [direction, setDirection] = useState<Direction>('south');
  const [visitorId, setVisitorId] = useState<string | null>(null);
  const [network, setNetwork] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const [remoteVisitors, setRemoteVisitors] = useState<Visitor[]>([]);
  const [visitorCount, setVisitorCount] = useState(0);
  const [isWaving, setIsWaving] = useState(false);
  const [viewportSize, setViewportSize] = useState<ViewportSize>({ width: 760, height: 560 });
  const didCenterRef = useRef(false);
  const initialTombsRef = useRef(initialTombs);
  const viewportRef = useRef<HTMLDivElement>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const lastMoveSentAtRef = useRef(0);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; cameraX: number; cameraY: number } | null>(null);
  const tombs = useMemo(() => gardenHidden ? [] : initialTombs, [gardenHidden, initialTombs]);
  const world = useWorldLayout(tombs);
  const selectedTomb = tombs.find((tomb) => tomb.id === selectedId) ?? null;
  const selectedTombId = selectedTomb?.id ?? null;
  const comments = selectedTombId && commentSnapshot?.tombId === selectedTombId ? commentSnapshot.items : [];
  const commentsLoading = Boolean(selectedTombId && hasSupabaseEnv() && commentSnapshot?.tombId !== selectedTombId);
  const directoryPageCount = Math.max(1, Math.ceil(tombs.length / DIRECTORY_PAGE_SIZE));
  const currentDirectoryPage = Math.min(directoryPage, directoryPageCount - 1);
  const directoryTombs = tombs.slice(
    currentDirectoryPage * DIRECTORY_PAGE_SIZE,
    (currentDirectoryPage + 1) * DIRECTORY_PAGE_SIZE,
  );
  const selfTone = visitorId ? visitorTone(visitorId) : 0;
  const visibleTombs = useMemo(() => tombs.filter((tomb) => {
    const point = world.point({ x: tomb.plot_x, z: tomb.plot_z });
    const x = point.x * camera.zoom + camera.x;
    const y = point.y * camera.zoom + camera.y;
    return x >= -180 && x <= viewportSize.width + 180 && y >= -220 && y <= viewportSize.height + 180;
  }), [camera, tombs, viewportSize, world]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const resize = () => setViewportSize({ width: viewport.clientWidth, height: viewport.clientHeight });
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isWaving) return;
    const timeout = window.setTimeout(() => setIsWaving(false), 1800);
    return () => window.clearTimeout(timeout);
  }, [isWaving]);

  useEffect(() => {
    if (!visitorId || didCenterRef.current) return;
    const viewport = viewportRef.current;
    if (!viewport?.clientWidth || !viewport.clientHeight) return;
    const point = world.point(selfPosition);
    const zoom = 0.84;
    setCamera({
      x: viewport.clientWidth / 2 - point.x * zoom,
      y: viewport.clientHeight / 2 - point.y * zoom,
      zoom,
    });
    didCenterRef.current = true;
  }, [selfPosition, visitorId, viewportSize, world]);

  useEffect(() => {
    if (!hasSupabaseEnv()) return;
    let active = true;
    let channel: RealtimeChannel | null = null;
    const supabase = createClient();

    async function joinGarden() {
      const { data: { user }, error } = await supabase.auth.getUser();
      if (!active) return;
      if (error || !user || user.is_anonymous || !user.identities?.some((identity) => identity.provider === 'github')) {
        setNetwork('disconnected');
        return;
      }

      const id = crypto.randomUUID();
      setVisitorId(id);
      setSelfPosition(findSpawn(initialTombsRef.current, id));
      channel = supabase.channel(ROOM_TOPIC, {
        config: { private: true, presence: { key: id } },
      });

      const syncPresence = () => {
        const state = channel?.presenceState() ?? {};
        const activeVisitors = Object.keys(state);
        setVisitorCount(activeVisitors.length);
        setRemoteVisitors((current) => current.filter((visitor) => activeVisitors.includes(visitor.visitorId)));
      };
      const isPresent = (visitorId: string) =>
        Object.prototype.hasOwnProperty.call(channel?.presenceState() ?? {}, visitorId);

      channel
        .on('presence', { event: 'sync' }, syncPresence)
        .on('presence', { event: 'join' }, syncPresence)
        .on('presence', { event: 'leave' }, syncPresence)
        .on('broadcast', { event: 'avatar_move' }, ({ payload }) => {
          const visitor = readMovePayload(payload as MovePayload);
          if (!visitor || visitor.visitorId === id || !isPresent(visitor.visitorId)) return;
          setRemoteVisitors((current) => [
            ...current.filter((item) => item.visitorId !== visitor.visitorId),
            { ...visitor, tone: visitorTone(visitor.visitorId), gesture: null, expiresAt: Date.now() + 9000 },
          ]);
        })
        .on('broadcast', { event: 'avatar_emote' }, ({ payload }) => {
          const emote = payload as EmotePayload;
          const visitor = readMovePayload(emote);
          if (!visitor || visitor.visitorId === id || !isPresent(visitor.visitorId) || emote.emote !== 'wave') return;
          setRemoteVisitors((current) => {
            return [
              ...current.filter((item) => item.visitorId !== visitor.visitorId),
              {
                ...visitor,
                tone: visitorTone(visitor.visitorId),
                gesture: 'wave',
                expiresAt: Date.now() + 9000,
              },
            ];
          });
        })
        .subscribe(async (status) => {
          if (!active) return;
          if (status === 'SUBSCRIBED') {
            channelRef.current = channel;
            setNetwork('connected');
            await channel?.track({ online: true });
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            channelRef.current = null;
            setNetwork('disconnected');
          }
        });

      const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT' || session?.user.is_anonymous) {
          setNetwork('disconnected');
          setRemoteVisitors([]);
          setVisitorCount(0);
          setVisitorId(null);
          didCenterRef.current = false;
          setGardenHidden(true);
          setSelectedId(null);
          channelRef.current = null;
          if (channel) void supabase.removeChannel(channel);
          router.refresh();
        }
      });

      return () => authListener.subscription.unsubscribe();
    }

    let unsubscribeAuth: (() => void) | undefined;
    void joinGarden().then((unsubscribe) => {
      unsubscribeAuth = unsubscribe;
    });

    const expiry = window.setInterval(() => {
      const now = Date.now();
      setRemoteVisitors((current) => current.filter((visitor) => visitor.expiresAt > now));
    }, 3000);

    return () => {
      active = false;
      window.clearInterval(expiry);
      unsubscribeAuth?.();
      channelRef.current = null;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [router]);

  useEffect(() => {
    if (!visitorId || network !== 'connected' || !channelRef.current) return;
    const elapsed = Date.now() - lastMoveSentAtRef.current;
    const delay = Math.max(0, 110 - elapsed);
    const timeout = window.setTimeout(() => {
      lastMoveSentAtRef.current = Date.now();
      void channelRef.current?.send({
        type: 'broadcast',
        event: 'avatar_move',
        payload: {
          visitor_id: visitorId,
          x: Math.round(selfPosition.x * 10) / 10,
          z: Math.round(selfPosition.z * 10) / 10,
          heading: direction,
          emote: null,
        },
      });
    }, delay);
    return () => window.clearTimeout(timeout);
  }, [direction, network, selfPosition, visitorId]);

  useEffect(() => {
    if (!visitorId || network !== 'connected') return;
    const heartbeat = window.setInterval(() => {
      const channel = channelRef.current;
      if (!channel) return;
      void channel.send({
        type: 'broadcast',
        event: 'avatar_move',
        payload: {
          visitor_id: visitorId,
          x: Math.round(selfPosition.x * 10) / 10,
          z: Math.round(selfPosition.z * 10) / 10,
          heading: direction,
          emote: null,
        },
      }).catch(() => undefined);
    }, 4500);
    return () => window.clearInterval(heartbeat);
  }, [direction, network, selfPosition, visitorId]);

  useEffect(() => {
    if (!hasSupabaseEnv()) return;
    const supabase = createClient();
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      if (refreshTimer) return;
      refreshTimer = setTimeout(() => {
        refreshTimer = undefined;
        router.refresh();
      }, 300);
    };
    const channel = supabase
      .channel('graveyard', { config: { private: true } })
      .on('broadcast', { event: 'tomb_created' }, refresh)
      .on('broadcast', { event: 'tomb_updated' }, refresh)
      .on('broadcast', { event: 'tomb_removed' }, refresh)
      .subscribe();

    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [router]);

  useEffect(() => {
    if (!selectedTombId || !hasSupabaseEnv()) {
      return;
    }

    const supabase = createClient();
    let active = true;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const pendingIds = new Set<string>();
    const loadComments = async (ids?: string[]) => {
      let query = supabase
        .from('comments')
        .select(PUBLIC_COMMENT_COLUMNS)
        .eq('tomb_id', selectedTombId)
        .neq('moderation_status', 'hidden')
        .order('created_at', { ascending: false });
      if (ids) query = query.in('id', ids);
      else query = query.limit(6);
      const { data } = await query;
      if (!active) return;
      setCommentSnapshot((current) => {
        const existing = current?.tombId === selectedTombId ? current.items : [];
        const byId = new Map(existing.map((item) => [item.id, item]));
        for (const comment of data ?? []) byId.set(comment.id, comment);
        return {
          tombId: selectedTombId,
          items: [...byId.values()]
            .sort((left, right) => right.created_at.localeCompare(left.created_at))
            .slice(0, 6),
        };
      });
    };

    const queueComment = (payload: { id?: unknown }) => {
      if (typeof payload.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(payload.id)) return;
      pendingIds.add(payload.id);
      if (refreshTimer) return;
      refreshTimer = setTimeout(() => {
        refreshTimer = undefined;
        const ids = [...pendingIds];
        pendingIds.clear();
        if (ids.length > 0) void loadComments(ids);
      }, 300);
    };
    void loadComments();

    const channel = supabase
      .channel(`tomb:${selectedTombId}`, { config: { private: true } })
      .on('broadcast', { event: 'comment_created' }, ({ payload }) => queueComment(payload))
      .on('broadcast', { event: 'comment_updated' }, ({ payload }) => queueComment(payload))
      .on('broadcast', { event: 'comment_removed' }, ({ payload }) => {
        if (typeof payload.id === 'string') {
          pendingIds.delete(payload.id);
          setCommentSnapshot((current) => current?.tombId === selectedTombId
            ? { ...current, items: current.items.filter((comment) => comment.id !== payload.id) }
            : current);
        }
      })
      .subscribe();

    return () => {
      active = false;
      if (refreshTimer) clearTimeout(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [selectedTombId]);

  const checkSignedIn = useCallback(async () => {
    const supabase = createClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    return !error && Boolean(user && !user.is_anonymous && user.identities?.some((identity) => identity.provider === 'github'));
  }, []);

  async function leaveOffering(kind: ReactionKind) {
    if (!selectedTomb || busyAction) return;
    setBusyAction(kind);
    setActionMessage('');
    try {
      if (!(await checkSignedIn())) {
        setActionMessage(interactions('signInRequired'));
        return;
      }
      const supabase = createClient();
      const { data, error } = await supabase.rpc('react', { p_tomb_id: selectedTomb.id, p_kind: kind });
      if (error) {
        if (error.message.includes('rate_limited')) {
          setActionMessage(interactions('rateLimited'));
          return;
        }
        if (error.message.includes('auth_required') || error.message.includes('permanent_session_required')) {
          setActionMessage(interactions('signInRequired'));
          return;
        }
        throw error;
      }
      const result = data?.[0];
      if (!result) throw new Error('empty_reaction_result');
      router.refresh();
      if (!result.inserted) {
        setActionMessage(interactions('alreadyReacted', {
          kind: interactions(kind === 'candle' ? 'candleNoun' : 'flowerNoun'),
        }));
      }
    } catch {
      setActionMessage(interactions('reactionFailed'));
    } finally {
      setBusyAction(null);
    }
  }

  async function leaveNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedTomb || busyAction) return;
    setBusyAction('note');
    setNoteMessage('');
    try {
      if (!(await checkSignedIn())) {
        setNoteMessage(commentsText('signInRequired'));
        return;
      }
      const parsed = commentCreateSchema.safeParse({
        tomb_id: selectedTomb.id,
        body: note,
        locale,
      });
      if (!parsed.success) {
        setNoteMessage(commentsText('validation'));
        return;
      }
      const supabase = createClient();
      const { error } = await supabase.functions.invoke('comment', { body: parsed.data });
      if (error) {
        const code = await readFunctionErrorCode(error);
        if (code === 'errors.rate_limited' || error.message.includes('rate_limited')) {
          setNoteMessage(commentsText('rateLimited'));
          return;
        }
        if (code === 'errors.content_rejected' || error.message.includes('content_rejected')) {
          setNoteMessage(commentsText('contentRejected'));
          return;
        }
        if (code === 'errors.unauthorized' || code === 'errors.auth_required') {
          setNoteMessage(commentsText('signInRequired'));
          return;
        }
        if (code === 'errors.not_found') {
          setNoteMessage(commentsText('notFound'));
          return;
        }
        throw error;
      }
      setNote('');
      setNoteMessage(t('noteSuccess'));
    } catch {
      setNoteMessage(t('noteFailure'));
    } finally {
      setBusyAction(null);
    }
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button, input, textarea, a')) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      cameraX: camera.x,
      cameraY: camera.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setCamera((current) => ({
      ...current,
      x: drag.cameraX + event.clientX - drag.startX,
      y: drag.cameraY + event.clientY - drag.startY,
    }));
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
  };

  const handleWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.08 : 0.92;
    setCamera((current) => ({ ...current, zoom: Math.min(1.5, Math.max(0.55, current.zoom * factor)) }));
  };

  function centerOnSelf() {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const point = world.point(selfPosition);
    const zoom = 0.84;
    setCamera({
      x: viewport.clientWidth / 2 - point.x * zoom,
      y: viewport.clientHeight / 2 - point.y * zoom,
      zoom,
    });
  }

  const moveSelf = (key: string) => {
    const delta: Partial<Record<string, { direction: Direction; x: number; z: number }>> = {
      w: { direction: 'north', x: 0, z: -1 },
      a: { direction: 'west', x: -1, z: 0 },
      s: { direction: 'south', x: 0, z: 1 },
      d: { direction: 'east', x: 1, z: 0 },
    };
    const step = delta[key.toLowerCase()];
    if (!step) return;
    setDirection(step.direction);
    const nextPosition = {
      x: Math.min(world.maxX, Math.max(0, selfPosition.x + step.x)),
      z: Math.min(world.maxZ, Math.max(0, selfPosition.z + step.z)),
    };
    setSelfPosition(nextPosition);
    const nearby = tombs.find((tomb) =>
      Math.abs(tomb.plot_x - nextPosition.x) + Math.abs(tomb.plot_z - nextPosition.z) <= 1,
    );
    const nextSelectedId = nearby?.id ?? null;
    if (nextSelectedId !== selectedId) {
      setNote('');
      setNoteMessage('');
      setActionMessage('');
    }
    setSelectedId(nextSelectedId);
  };

  function handleMapKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    const panAmount = 56;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      setCamera((current) => ({
        ...current,
        x: current.x + (event.key === 'ArrowLeft' ? panAmount : event.key === 'ArrowRight' ? -panAmount : 0),
        y: current.y + (event.key === 'ArrowUp' ? panAmount : event.key === 'ArrowDown' ? -panAmount : 0),
      }));
      return;
    }
    if (['w', 'a', 's', 'd'].includes(event.key.toLowerCase())) {
      event.preventDefault();
      moveSelf(event.key);
    }
  }

  function visitTomb(tomb: GardenTomb) {
    setSelectedId(tomb.id);
    setActionMessage('');
    setNoteMessage('');
    setNote('');
    setDirection('south');
    setSelfPosition({ x: tomb.plot_x, z: Math.min(world.maxZ, tomb.plot_z + 1) });
  }

  async function wave() {
    setIsWaving(true);
    if (!visitorId || network !== 'connected') return;
    try {
      await channelRef.current?.send({
        type: 'broadcast',
        event: 'avatar_emote',
        payload: {
          visitor_id: visitorId,
          x: Math.round(selfPosition.x * 10) / 10,
          z: Math.round(selfPosition.z * 10) / 10,
          heading: direction,
          emote: 'wave',
        },
      });
    } catch {
      // A failed gesture does not block the visitor from continuing through the garden.
    }
  }

  const selectedPoint = selectedTomb ? world.point({ x: selectedTomb.plot_x, z: selectedTomb.plot_z }) : null;
  const selfPoint = world.point(selfPosition);

  return (
    <section className={styles.garden} aria-label={t('mapLabel')}>
      <div className={styles.toolbar}>
        <p className={styles.status} role="status">
          <span className={network === 'connected' ? styles.statusDotConnected : styles.statusDot} aria-hidden="true" />
          {network === 'connected' ? t('connected') : network === 'connecting' ? t('connecting') : t('disconnected')}
          <span className={styles.visitorCount}>{t('visitorCount', { count: visitorCount })}</span>
        </p>
        <div className={styles.mapControls} role="group" aria-label={t('mapLabel')}>
          <button type="button" className={styles.mapControl} onClick={() => setCamera((current) => ({ ...current, zoom: Math.min(1.5, current.zoom + 0.12) }))} aria-label={t('zoomIn')}>+</button>
          <button type="button" className={styles.mapControl} onClick={() => setCamera((current) => ({ ...current, zoom: Math.max(0.55, current.zoom - 0.12) }))} aria-label={t('zoomOut')}>−</button>
          <button type="button" className={styles.mapControl} onClick={centerOnSelf} aria-label={t('resetView')}>⌂</button>
        </div>
      </div>

      <div className={styles.layout}>
        <div
          ref={viewportRef}
          className={styles.viewport}
          role="region"
          aria-label={t('mapLabel')}
          aria-describedby="garden-movement-help"
          tabIndex={0}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
          onKeyDown={handleMapKeyDown}
        >
          <div className={styles.world} style={{
            width: `${world.width}px`,
            height: `${world.height}px`,
            transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`,
          }}>
            <svg className={styles.terrain} viewBox={`0 0 ${world.width} ${world.height}`} aria-hidden="true" focusable="false">
              <defs>
                <pattern id="garden-diamonds" width="152" height="76" patternUnits="userSpaceOnUse">
                  <path d="M0 38 76 0l76 38-76 38Z" fill="none" stroke="var(--grass-light)" strokeOpacity=".26" strokeWidth="2" />
                  <path d="M0 38h152M76 0v76" fill="none" stroke="var(--grass-deep)" strokeOpacity=".28" strokeWidth="1" />
                </pattern>
              </defs>
              <rect width={world.width} height={world.height} fill="var(--grass)" />
              <rect width={world.width} height={world.height} fill="url(#garden-diamonds)" />
              <path
                d={`M70 ${world.height - 100} C ${world.width * 0.28} ${world.height * 0.68}, ${world.width * 0.54} ${world.height * 0.51}, ${world.width - 65} 118`}
                fill="none"
                stroke="var(--old-dark)"
                strokeWidth="46"
                strokeLinecap="square"
                strokeDasharray="12 5"
                opacity=".76"
              />
              <path
                d={`M70 ${world.height - 100} C ${world.width * 0.28} ${world.height * 0.68}, ${world.width * 0.54} ${world.height * 0.51}, ${world.width - 65} 118`}
                fill="none"
                stroke="var(--old-light)"
                strokeWidth="2"
                strokeDasharray="2 16"
                opacity=".62"
              />
            </svg>

            {world.trees.map((point, index) => (
              <div key={`tree-${index}`} className={styles.tree} style={{ left: point.x, top: point.y }} aria-hidden="true">
                <span className={styles.treeCrown} />
                <span className={styles.treeTrunk} />
              </div>
            ))}

            {visibleTombs.map((tomb) => {
              const point = world.point({ x: tomb.plot_x, z: tomb.plot_z });
              return (
                <button
                  key={tomb.id}
                  type="button"
                  className={`${styles.tombMarker} palette-${tomb.palette}${selectedId === tomb.id ? ` ${styles.tombMarkerSelected}` : ''}`}
                  style={{ left: point.x, top: point.y, zIndex: Math.round(point.y) }}
                  data-design={tomb.design}
                  aria-label={t('selectGrave', {
                    name: tomb.project_name,
                    candles: tomb.candle_count,
                    flowers: tomb.flower_count,
                  })}
                  aria-pressed={selectedId === tomb.id}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => visitTomb(tomb)}
                >
                  <span className={styles.stone} style={{ rotate: `${tomb.rotation * 90}deg` }} aria-hidden="true"><span className={styles.stoneMark} /></span>
                  <span className={styles.markerName}>{tomb.project_name}</span>
                  <span className={styles.markerOfferings} aria-hidden="true">
                    <span className={styles.miniCandle} />{tomb.candle_count.toLocaleString(locale)}
                    <span className={styles.miniFlower} />{tomb.flower_count.toLocaleString(locale)}
                  </span>
                </button>
              );
            })}

            {remoteVisitors.map((visitor) => {
              const point = world.point(visitor);
              return (
                <div
                  key={visitor.visitorId}
                  className={`${styles.visitor} ${VISITOR_TONES[visitor.tone]}`}
                  style={{ left: point.x, top: point.y, zIndex: Math.round(point.y) + 1 }}
                  role="img"
                  aria-label={t('visitorAccessible')}
                  title={t('visitorAccessible')}
                >
                  <span className={styles.visitorSprite} aria-hidden="true"><span /></span>
                  {visitor.gesture === 'wave' && <span className={styles.waveMark} aria-hidden="true">⌒</span>}
                </div>
              );
            })}

            {visitorId && (
              <div
                className={`${styles.visitor} ${VISITOR_TONES[selfTone]} ${isWaving ? styles.visitorWaving : ''}`}
                style={{ left: selfPoint.x, top: selfPoint.y, zIndex: Math.round(selfPoint.y) + 2 }}
                role="img"
                aria-label={t('visitorAccessible')}
                title={t('visitorAccessible')}
              >
                <span className={styles.visitorSprite} aria-hidden="true"><span /></span>
                {isWaving && <span className={styles.waveMark} aria-hidden="true">⌒</span>}
              </div>
            )}

            {selectedPoint && <span className={styles.selectionRing} style={{ left: selectedPoint.x, top: selectedPoint.y }} aria-hidden="true" />}
            {tombs.length === 0 && <p className={styles.emptyWorld}>{t('empty')}</p>}
          </div>
        </div>

        <aside className={styles.details} aria-label={selectedTomb ? t('selected') : t('chooseGrave')}>
          {selectedTomb ? (
            <>
              <div className={styles.detailsHeader}>
                <div>
                  <p className={styles.selectionLabel}>{t('selected')}</p>
                  <h2 aria-live="polite" aria-atomic="true">{selectedTomb.project_name}</h2>
                </div>
                <button type="button" className={styles.closeButton} onClick={() => {
                  setSelectedId(null);
                  setNote('');
                  setNoteMessage('');
                }} aria-label={t('closeDetails')}>×</button>
              </div>
              {selectedTomb.memorable && <blockquote className={styles.memorable}>{selectedTomb.memorable}</blockquote>}
              {selectedTomb.description && <p className={styles.description}>{selectedTomb.description}</p>}
              <p className={styles.counterLine} aria-live="polite">
                {interactions('counts', { candles: selectedTomb.candle_count, flowers: selectedTomb.flower_count })}
              </p>
              <section className={styles.offeringSection} aria-labelledby="garden-offerings-heading">
                <h3 id="garden-offerings-heading">{t('offeringsHeading')}</h3>
                <div className={styles.offeringButtons}>
                  {REACTIONS.map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      className={styles.offeringButton}
                      disabled={busyAction !== null}
                      onClick={() => void leaveOffering(kind)}
                    >
                      {busyAction === kind ? interactions('working') : t(kind)}
                    </button>
                  ))}
                </div>
                <p className={styles.feedback} role="status" aria-live="polite">{actionMessage}</p>
              </section>
              <form className={styles.noteForm} onSubmit={(event) => void leaveNote(event)}>
                <h3>{t('noteHeading')}</h3>
                <label htmlFor="garden-note">{t('noteLabel')}</label>
                <textarea
                  id="garden-note"
                  value={note}
                  onChange={(event) => setNote(event.currentTarget.value)}
                  rows={3}
                  maxLength={500}
                  required
                  placeholder={commentsText('bodyPlaceholder')}
                />
                <button type="submit" className={styles.noteButton} disabled={busyAction !== null || note.trim().length === 0}>
                  {busyAction === 'note' ? t('noteSending') : t('noteSubmit')}
                </button>
                <p className={styles.feedback} role="status" aria-live="polite">{noteMessage}</p>
              </form>
              <section className={styles.notes} aria-labelledby="garden-notes-heading">
                <h3 id="garden-notes-heading">{t('notesHeading')}</h3>
                {commentsLoading ? (
                  <p className={styles.muted}>{commentsText('sending')}</p>
                ) : comments.length === 0 ? (
                  <p className={styles.muted}>{t('noNotes')}</p>
                ) : (
                  <ul>
                    {comments.map((comment) => (
                      <li key={comment.id} lang={comment.locale}>
                        {comment.moderation_status === 'flagged' ? (
                          <details>
                            <summary>{graveText('flagged')}</summary>
                            <p>{comment.body}</p>
                          </details>
                        ) : (
                          <p>{comment.body}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <Link className={styles.fullTombLink} href={`/t/${selectedTomb.slug}`}>{t('viewGrave')}</Link>
            </>
          ) : (
            <div className={styles.emptyDetails}>
              <span className={styles.emptyLeaf} aria-hidden="true">✦</span>
              <p>{t('chooseGrave')}</p>
            </div>
          )}
        </aside>
      </div>

      <details className={styles.directory}>
        <summary>{t('directoryTitle', { count: tombs.length })}</summary>
        <p>{t('directoryHelp')}</p>
        {directoryTombs.length > 0 ? (
          <ol>
            {directoryTombs.map((tomb) => (
              <li key={tomb.id}>
                <Link href={`/t/${tomb.slug}`}>{tomb.project_name}</Link>
              </li>
            ))}
          </ol>
        ) : (
          <p>{t('empty')}</p>
        )}
        <div className={styles.directoryControls}>
          <button
            type="button"
            disabled={currentDirectoryPage === 0}
            onClick={() => setDirectoryPage((page) => Math.max(0, page - 1))}
          >
            {t('directoryPrevious')}
          </button>
          <span aria-live="polite">{t('directoryPage', { page: currentDirectoryPage + 1, pages: directoryPageCount })}</span>
          <button
            type="button"
            disabled={currentDirectoryPage >= directoryPageCount - 1}
            onClick={() => setDirectoryPage((page) => Math.min(directoryPageCount - 1, page + 1))}
          >
            {t('directoryNext')}
          </button>
        </div>
        <Link className={styles.directoryAll} href="/">{t('directoryAll')}</Link>
      </details>

      <div className={styles.footerBar}>
        <p id="garden-movement-help">{t('movementHelp')}</p>
        <div className={styles.footerActions}>
          <div className={styles.directionPad} role="group" aria-label={t('movementLabel')}>
            <button type="button" className={`${styles.directionButton} ${styles.directionNorth}`} onClick={() => moveSelf('w')} aria-label={t('moveNorth')}><span aria-hidden="true">↑</span></button>
            <button type="button" className={`${styles.directionButton} ${styles.directionWest}`} onClick={() => moveSelf('a')} aria-label={t('moveWest')}><span aria-hidden="true">←</span></button>
            <button type="button" className={`${styles.directionButton} ${styles.directionSouth}`} onClick={() => moveSelf('s')} aria-label={t('moveSouth')}><span aria-hidden="true">↓</span></button>
            <button type="button" className={`${styles.directionButton} ${styles.directionEast}`} onClick={() => moveSelf('d')} aria-label={t('moveEast')}><span aria-hidden="true">→</span></button>
          </div>
          <button type="button" className={styles.waveButton} onClick={() => void wave()}>{t('wave')}</button>
        </div>
      </div>
    </section>
  );
}
