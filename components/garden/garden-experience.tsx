'use client';

import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { Link } from '@/i18n/navigation';
import { Constants } from '@/lib/database.types';
import { PUBLIC_COMMENT_COLUMNS, type PublicComment } from '@/lib/supabase/queries';
import { createClient } from '@/lib/supabase/client';
import { hasSupabaseEnv } from '@/lib/supabase/env';
import { commentCreateSchema } from '@/supabase/functions/_shared/schemas.ts';
import { getGardenAmbience, type GardenAmbience } from '@/lib/garden/ambience';
import { RoomSelector } from './room-selector';
import { TombStele } from './tomb-stele';
import { DEFAULT_GARDEN_ROOM_SLUG, type GardenRoom } from './rooms';
import type { GardenTomb } from './types';
import {
  advanceEncounter,
  createEncounterState,
  type EncounterState,
  type GardenEventDefinition,
  type GardenEventZone,
} from '@/lib/garden/event-triggers';
import type { GardenEmote, SceneDirection, SceneEncounter, ScenePosition, SceneVisitor } from './hd2d-scene';
import styles from './garden-experience.module.css';

const HD2DScene = dynamic(() => import('./hd2d-scene'), {
  ssr: false,
  loading: () => <div className={styles.loading} aria-hidden="true" />,
});

type ReactionKind = (typeof Constants.public.Enums.reaction_kind)[number];
type GardenExperienceProps = {
  tombs: GardenTomb[];
  locale: 'en' | 'es';
  rooms: GardenRoom[];
  zones: GardenEventZone[];
  definitions: GardenEventDefinition[];
};
type Visitor = SceneVisitor & { expiresAt: number; emoteExpiresAt: number };
type CommentSnapshot = { tombId: string; items: PublicComment[] };
type MovePayload = { visitor_id?: unknown; x?: unknown; z?: unknown; heading?: unknown; emote?: unknown };
type TourStep = 'controls' | 'greetings' | 'grave' | 'offerings' | 'rooms';
type TourStepData = { title: string; body: string };

const REACTIONS = Constants.public.Enums.reaction_kind;
const DIRECTIONS: readonly SceneDirection[] = [
  'north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west',
];
const TOUR_STEPS: readonly TourStep[] = ['controls', 'greetings', 'grave', 'offerings', 'rooms'];
const TOUR_STORAGE_KEY = 'aquiyace-garden-tour-v1';
const VISITOR_CHANNEL_PREFIX = 'garden:';
const EMOTES: readonly GardenEmote[] = ['wave', 'heart', 'flower', 'sparkles'];
const EMOTE_LABELS: Record<GardenEmote, 'emotes.wave' | 'emotes.heart' | 'emotes.flower' | 'emotes.sparkles'> = {
  wave: 'emotes.wave',
  heart: 'emotes.heart',
  flower: 'emotes.flower',
  sparkles: 'emotes.sparkles',
};
const EMOTE_GLYPHS: Record<GardenEmote, string> = { wave: '👋', heart: '💚', flower: '🌼', sparkles: '✨' };
const APPEARANCE_OPTIONS = [0, 1, 2, 3, 4, 5, 6, 7] as const;
const APPEARANCE_STORAGE_KEY = 'aquiyace-garden-appearance-v1';
const APPEARANCE_SWATCHES = ['#789f95', '#a391b2', '#c37876', '#788bad', '#798454', '#bd986d', '#698ba1', '#785f70'] as const;
const APPEARANCE_LABELS: Record<(typeof APPEARANCE_OPTIONS)[number],
  'appearance.moss' | 'appearance.lilac' | 'appearance.coral' | 'appearance.sky' |
  'appearance.olive' | 'appearance.sand' | 'appearance.ocean' | 'appearance.plum'> = {
  0: 'appearance.moss',
  1: 'appearance.lilac',
  2: 'appearance.coral',
  3: 'appearance.sky',
  4: 'appearance.olive',
  5: 'appearance.sand',
  6: 'appearance.ocean',
  7: 'appearance.plum',
};
const SPECIAL_GHOST_EVENTS: Record<string, 'mourner' | 'watcher'> = {
  'lantern-keeper': 'mourner',
  'willow-bench': 'watcher',
  'moonlit-walker': 'watcher',
};

function isDirection(value: unknown): value is SceneDirection {
  return typeof value === 'string' && DIRECTIONS.includes(value as SceneDirection);
}

function isGardenEmote(value: unknown): value is GardenEmote {
  return typeof value === 'string' && EMOTES.includes(value as GardenEmote);
}

function isAppearance(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) < APPEARANCE_OPTIONS.length;
}

function isVisitorId(value: unknown): value is string {
  return typeof value === 'string' && /^v-[0-9a-f-]{8,36}$/i.test(value);
}

function visitorTone(id: string): number {
  let value = 0;
  for (const character of id) value = (value + character.charCodeAt(0)) % APPEARANCE_OPTIONS.length;
  return value;
}

function readMovePayload(value: unknown, maxX: number, maxZ: number, includeEmote = false): Omit<SceneVisitor, 'tone' | 'emote'> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const payload = value as MovePayload;
  const keys = Object.keys(value);
  if (keys.length > 5 || keys.some((key) => !['visitor_id', 'x', 'z', 'heading', 'emote'].includes(key))) return null;
  if (includeEmote !== (payload.emote !== undefined)) return null;
  if (
    !isVisitorId(payload.visitor_id) ||
    typeof payload.x !== 'number' || !Number.isFinite(payload.x) ||
    typeof payload.z !== 'number' || !Number.isFinite(payload.z) ||
    !isDirection(payload.heading)
  ) return null;
  if (payload.emote !== undefined && !isGardenEmote(payload.emote)) return null;
  const x = payload.x;
  const z = payload.z;
  if (x < 0 || x > maxX || z < 0 || z > maxZ || !Number.isInteger(x * 10) || !Number.isInteger(z * 10)) return null;
  return { visitorId: payload.visitor_id, x, z, direction: payload.heading };
}

function findSpawn(tombs: readonly GardenTomb[], maxX: number, maxZ: number): ScenePosition {
  const occupied = new Set(tombs.map((tomb) => `${tomb.plot_x}:${tomb.plot_z}`));
  for (let z = 0; z <= maxZ; z += 1) {
    for (let x = 0; x <= maxX; x += 1) {
      if (!occupied.has(`${x}:${z}`)) return { x, z };
    }
  }
  return { x: 1, z: 1 };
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

export function GardenExperience({ tombs, locale, rooms, zones, definitions }: GardenExperienceProps) {
  const t = useTranslations('Garden');
  const interactions = useTranslations('Interactions');
  const commentsText = useTranslations('Comments');
  const graveText = useTranslations('Grave');
  const router = useRouter();
  const [roomSlug, setRoomSlug] = useState(() =>
    rooms.find((room) => room.slug === DEFAULT_GARDEN_ROOM_SLUG)?.slug ?? rooms[0]?.slug ?? DEFAULT_GARDEN_ROOM_SLUG,
  );
  const [visitorId, setVisitorId] = useState<string | null>(null);
  const [network, setNetwork] = useState<'connecting' | 'connected' | 'disconnected'>(() =>
    hasSupabaseEnv() ? 'connecting' : 'disconnected',
  );
  const [visitorCount, setVisitorCount] = useState(0);
  const [remoteVisitors, setRemoteVisitors] = useState<Visitor[]>([]);
  const [player, setPlayer] = useState<ScenePosition>({ x: 1, z: 2 });
  const [direction, setDirection] = useState<SceneDirection>('south');
  const [showAvatar, setShowAvatar] = useState(true);
  const [activeEmote, setActiveEmote] = useState<GardenEmote | null>(null);
  const [appearance, setAppearance] = useState<number>(0);
  const [appearanceLoaded, setAppearanceLoaded] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [flowerMomentId, setFlowerMomentId] = useState<string | null>(null);
  const [ambience, setAmbience] = useState<GardenAmbience>({ period: 'day', season: 'spring', weather: 'clear' });
  const [touchDirections, setTouchDirections] = useState<SceneDirection[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [nearbyId, setNearbyId] = useState<string | null>(null);
  const [roomPickerOpen, setRoomPickerOpen] = useState(false);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [tourStep, setTourStep] = useState<number | null>(null);
  const [activeEncounter, setActiveEncounter] = useState<{
    scene: SceneEncounter;
    title: string;
    body: string;
    durationSeconds: number;
  } | null>(null);
  const [sceneUnavailable, setSceneUnavailable] = useState(false);
  const [commentSnapshot, setCommentSnapshot] = useState<CommentSnapshot | null>(null);
  const [note, setNote] = useState('');
  const [noteMessage, setNoteMessage] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [busyAction, setBusyAction] = useState<ReactionKind | 'note' | null>(null);
  const tourDialogRef = useRef<HTMLDialogElement>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const visitorIdRef = useRef<string | null>(null);
  const appearanceRef = useRef(appearance);
  const appearanceChangedRef = useRef(false);
  const remoteAppearanceRef = useRef(new Map<string, number>());
  const playerRef = useRef(player);
  const directionRef = useRef(direction);
  const lastSentRef = useRef('');
  const lastHeartbeatAtRef = useRef(0);
  const lastEmoteAtRef = useRef(0);
  const emoteTimeoutRef = useRef<number | null>(null);
  const flowerTimeoutRef = useRef<number | null>(null);
  const clockRef = useRef(0);
  const tombsRef = useRef(tombs);
  const boundsRef = useRef({ x: 0, z: 0 });
  const visitorCountRef = useRef(visitorCount);
  const encounterStateRef = useRef<EncounterState>(createEncounterState());
  const tombsById = useMemo(() => new Map(tombs.map((tomb) => [tomb.id, tomb])), [tombs]);
  const selectedTomb = selectedId ? tombsById.get(selectedId) ?? null : null;
  const nearbyTomb = nearbyId ? tombsById.get(nearbyId) ?? null : null;
  const comments = selectedTomb && commentSnapshot?.tombId === selectedTomb.id ? commentSnapshot.items : [];
  const commentsLoading = Boolean(selectedTomb && hasSupabaseEnv() && commentSnapshot?.tombId !== selectedTomb.id);
  const worldBounds = useMemo(() => tombs.reduce((bounds, tomb) => ({
    x: Math.max(bounds.x, tomb.plot_x + 1),
    z: Math.max(bounds.z, tomb.plot_z + 1),
  }), { x: 22, z: 6 }), [tombs]);
  const { x: maxX, z: maxZ } = worldBounds;
  const roomZones = useMemo(() => zones.filter((zone) => zone.room_slug === roomSlug), [roomSlug, zones]);
  const roomEvents = useMemo(() => {
    const zoneIds = new Set(roomZones.map((zone) => zone.id));
    return definitions.filter((event) => zoneIds.has(event.zone_id));
  }, [definitions, roomZones]);
  const eventEncounter = activeEncounter?.scene ?? null;
  const stepName = TOUR_STEPS[tourStep ?? 0] ?? 'controls';
  const tourData: TourStepData = {
    controls: { title: t('tour.controlsTitle'), body: t('tour.controlsBody') },
    greetings: { title: t('tour.greetingsTitle'), body: t('tour.greetingsBody') },
    grave: { title: t('tour.graveTitle'), body: t('tour.graveBody') },
    offerings: { title: t('tour.offeringsTitle'), body: t('tour.offeringsBody') },
    rooms: { title: t('tour.roomsTitle'), body: t('tour.roomsBody') },
  }[stepName];
  const selectedTombId = selectedTomb?.id ?? null;

  useEffect(() => {
    document.body.classList.add('garden-fullscreen-active');
    let tourTimer: number | undefined;
    try {
      if (window.localStorage.getItem(TOUR_STORAGE_KEY) !== 'done') {
        tourTimer = window.setTimeout(() => setTourStep(0), 0);
      }
    } catch {
      tourTimer = window.setTimeout(() => setTourStep(0), 0);
    }
    return () => {
      if (tourTimer !== undefined) window.clearTimeout(tourTimer);
      document.body.classList.remove('garden-fullscreen-active');
    };
  }, []);

  useEffect(() => {
    const updateAmbience = () => {
      const next = getGardenAmbience(new Date(), roomSlug);
      setAmbience((current) => current.period === next.period && current.season === next.season && current.weather === next.weather
        ? current
        : next);
    };
    updateAmbience();
    const timer = window.setInterval(updateAmbience, 60_000);
    return () => window.clearInterval(timer);
  }, [roomSlug]);

  useEffect(() => () => {
    if (emoteTimeoutRef.current !== null) window.clearTimeout(emoteTimeoutRef.current);
    if (flowerTimeoutRef.current !== null) window.clearTimeout(flowerTimeoutRef.current);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const stored = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
        const value = stored === null ? null : Number(stored);
        if (!appearanceChangedRef.current && value !== null && isAppearance(value)) setAppearance(value);
      } catch {
        // Appearance remains in memory when browser storage is unavailable.
      }
      setAppearanceLoaded(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    appearanceRef.current = appearance;
    if (!appearanceLoaded) return;
    try {
      window.localStorage.setItem(APPEARANCE_STORAGE_KEY, String(appearance));
    } catch {
      // The visitor can still use this appearance for the current session.
    }
  }, [appearance, appearanceLoaded]);

  useEffect(() => {
    const updateClock = () => { clockRef.current = Date.now(); };
    updateClock();
    const timer = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => { playerRef.current = player; }, [player]);
  useEffect(() => { directionRef.current = direction; }, [direction]);
  useEffect(() => {
    tombsRef.current = tombs;
    boundsRef.current = worldBounds;
    visitorCountRef.current = visitorCount;
  }, [tombs, visitorCount, worldBounds]);

  useEffect(() => {
    const dialog = tourDialogRef.current;
    if (!dialog || tourStep === null || dialog.open) return;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [tourStep]);

  useEffect(() => {
    if (!hasSupabaseEnv()) {
      return;
    }
    const supabase = createClient();
    let active = true;
    let channel: RealtimeChannel | null = null;
    let authSubscription: ReturnType<typeof supabase.auth.onAuthStateChange>['data']['subscription'] | null = null;

    const joinRoom = async () => {
      const { data: { user }, error } = await supabase.auth.getUser();
      if (!active) return;
      if (error || !user || user.is_anonymous || !user.identities?.some((identity) => identity.provider === 'github')) {
        setNetwork('disconnected');
        return;
      }

      const id = visitorIdRef.current ?? `v-${crypto.randomUUID()}`;
      visitorIdRef.current = id;
      setVisitorId(id);
      const spawn = findSpawn(tombsRef.current, boundsRef.current.x, boundsRef.current.z);
      setPlayer(spawn);
      setNearbyId(null);
      encounterStateRef.current = createEncounterState();
      lastSentRef.current = '';
      channel = supabase.channel(`${VISITOR_CHANNEL_PREFIX}${roomSlug}`, {
        config: { private: true, presence: { key: id } },
      });
      channelRef.current = channel;

      const syncPresence = () => {
        if (!active) return;
        const presence = channel?.presenceState() ?? {};
        const members = Object.keys(presence);
        for (const idToCheck of remoteAppearanceRef.current.keys()) {
          if (!members.includes(idToCheck)) remoteAppearanceRef.current.delete(idToCheck);
        }
        for (const [memberId, states] of Object.entries(presence)) {
          if (!isVisitorId(memberId) || !Array.isArray(states)) continue;
          const state = [...states].reverse().find((entry) =>
            typeof entry === 'object' && entry !== null && isAppearance((entry as { appearance?: unknown }).appearance),
          ) as { appearance: number } | undefined;
          if (state) remoteAppearanceRef.current.set(memberId, state.appearance);
        }
        setVisitorCount(members.length);
        setRemoteVisitors((current) => current
          .filter((visitor) => members.includes(visitor.visitorId))
          .map((visitor) => {
            const tone = remoteAppearanceRef.current.get(visitor.visitorId) ?? visitorTone(visitor.visitorId);
            return visitor.tone === tone ? visitor : { ...visitor, tone };
          }));
      };
      const isPresent = (idToCheck: string) => Object.prototype.hasOwnProperty.call(channel?.presenceState() ?? {}, idToCheck);
      channel
        .on('presence', { event: 'sync' }, syncPresence)
        .on('presence', { event: 'join' }, syncPresence)
        .on('presence', { event: 'leave' }, syncPresence)
        .on('broadcast', { event: 'avatar_move' }, ({ payload }) => {
          if (!active) return;
          const visitor = readMovePayload(payload, boundsRef.current.x, boundsRef.current.z);
          if (!visitor || visitor.visitorId === id || !isPresent(visitor.visitorId)) return;
          const now = Date.now();
          setRemoteVisitors((current) => {
            const previous = current.find((item) => item.visitorId === visitor.visitorId);
            const emote = previous && previous.emoteExpiresAt > now ? previous.emote : null;
            return [
              ...current.filter((item) => item.visitorId !== visitor.visitorId),
              {
                ...visitor,
                tone: remoteAppearanceRef.current.get(visitor.visitorId) ?? visitorTone(visitor.visitorId),
                emote,
                expiresAt: now + Math.max(18_000, Math.ceil((visitorCountRef.current ** 2 * 1000) / 20) * 3),
                emoteExpiresAt: emote && previous ? previous.emoteExpiresAt : 0,
              },
            ];
          });
        })
        .on('broadcast', { event: 'avatar_emote' }, ({ payload }) => {
          if (!active) return;
          const visitor = readMovePayload(payload, boundsRef.current.x, boundsRef.current.z, true);
          const emote = payload && typeof payload === 'object' ? (payload as { emote?: unknown }).emote : null;
          if (!visitor || !isGardenEmote(emote) || visitor.visitorId === id || !isPresent(visitor.visitorId)) return;
          setRemoteVisitors((current) => [
            ...current.filter((item) => item.visitorId !== visitor.visitorId),
            {
              ...visitor,
              tone: remoteAppearanceRef.current.get(visitor.visitorId) ?? visitorTone(visitor.visitorId),
              emote,
              expiresAt: Date.now() + Math.max(18_000, Math.ceil((visitorCountRef.current ** 2 * 1000) / 20) * 3),
              emoteExpiresAt: Date.now() + 1800,
            },
          ]);
        })
        .subscribe(async (status) => {
          if (!active) return;
          if (status === 'SUBSCRIBED') {
            channelRef.current = channel;
            lastSentRef.current = '';
            setNetwork('connected');
            await channel?.track({ online: true, appearance: appearanceRef.current });
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            channelRef.current = null;
            setNetwork('disconnected');
            setVisitorCount(0);
            setRemoteVisitors([]);
            remoteAppearanceRef.current.clear();
          }
        });

      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        if (!active) return;
        if (event === 'SIGNED_OUT' || session?.user.is_anonymous) {
          active = false;
          setNetwork('disconnected');
          setVisitorCount(0);
          setRemoteVisitors([]);
          remoteAppearanceRef.current.clear();
          setVisitorId(null);
          channelRef.current = null;
          setSelectedId(null);
          if (channel) {
            void supabase.removeChannel(channel);
            channel = null;
          }
          router.refresh();
        }
      });
      authSubscription = data.subscription;
    };

    void joinRoom();
    const expiry = window.setInterval(() => {
      const now = Date.now();
      setRemoteVisitors((current) => current
        .filter((visitor) => visitor.expiresAt > now)
        .map((visitor) => visitor.emoteExpiresAt > now || !visitor.emote
          ? visitor
          : { ...visitor, emote: null }));
    }, 3000);

    return () => {
      active = false;
      window.clearInterval(expiry);
      authSubscription?.unsubscribe();
      channelRef.current = null;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [roomSlug, router]);

  useEffect(() => {
    const participants = Math.max(1, visitorCount);
    const intervalMs = Math.max(125, Math.ceil((participants * participants * 1000) / 20));
    const heartbeat = window.setInterval(() => {
      const channel = channelRef.current;
      if (!channel || !visitorId || network !== 'connected' || !showAvatar) return;
      const current = playerRef.current;
      const facing = directionRef.current;
      const signature = `${Math.round(current.x * 10)}:${Math.round(current.z * 10)}:${facing}`;
      const now = Date.now();
      if (signature === lastSentRef.current && now - lastHeartbeatAtRef.current < 4000) return;
      lastSentRef.current = signature;
      lastHeartbeatAtRef.current = now;
      void channel.send({
        type: 'broadcast',
        event: 'avatar_move',
        payload: {
          visitor_id: visitorId,
          x: Math.round(current.x * 10) / 10,
          z: Math.round(current.z * 10) / 10,
          heading: facing,
        },
      }).catch(() => undefined);
    }, intervalMs);
    return () => window.clearInterval(heartbeat);
  }, [network, showAvatar, visitorCount, visitorId]);

  useEffect(() => {
    if (!hasSupabaseEnv()) return;
    const supabase = createClient();
    let refreshTimer: number | undefined;
    const refresh = () => {
      if (refreshTimer) return;
      refreshTimer = window.setTimeout(() => {
        refreshTimer = undefined;
        router.refresh();
      }, 300);
    };
    const channel = supabase.channel('graveyard', { config: { private: true } })
      .on('broadcast', { event: 'tomb_created' }, refresh)
      .on('broadcast', { event: 'tomb_updated' }, refresh)
      .on('broadcast', { event: 'tomb_removed' }, refresh)
      .subscribe();
    return () => {
      if (refreshTimer) window.clearTimeout(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [router]);

  useEffect(() => {
    if (!activeEncounter) return;
    const timeout = window.setTimeout(() => setActiveEncounter(null), activeEncounter.durationSeconds * 1000);
    return () => window.clearTimeout(timeout);
  }, [activeEncounter]);

  useEffect(() => {
    if (!selectedTombId || !hasSupabaseEnv()) return;
    const supabase = createClient();
    let active = true;
    let refreshTimer: number | undefined;
    const pendingIds = new Set<string>();
    const loadComments = async (ids?: string[]) => {
      let query = supabase.from('comments')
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
      refreshTimer = window.setTimeout(() => {
        refreshTimer = undefined;
        const ids = [...pendingIds];
        pendingIds.clear();
        if (ids.length) void loadComments(ids);
      }, 300);
    };
    void loadComments();
    const channel = supabase.channel(`tomb:${selectedTombId}`, { config: { private: true } })
      .on('broadcast', { event: 'comment_created' }, ({ payload }) => queueComment(payload))
      .on('broadcast', { event: 'comment_updated' }, ({ payload }) => queueComment(payload))
      .on('broadcast', { event: 'comment_removed' }, ({ payload }) => {
        if (typeof payload.id !== 'string') return;
        pendingIds.delete(payload.id);
        setCommentSnapshot((current) => current?.tombId === selectedTombId
          ? { ...current, items: current.items.filter((comment) => comment.id !== payload.id) }
          : current);
      })
      .subscribe();
    return () => {
      active = false;
      if (refreshTimer) window.clearTimeout(refreshTimer);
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
      if (result.inserted && kind === 'flower') {
        setFlowerMomentId(selectedTomb.id);
        if (flowerTimeoutRef.current !== null) window.clearTimeout(flowerTimeoutRef.current);
        flowerTimeoutRef.current = window.setTimeout(() => setFlowerMomentId(null), 1800);
        setActionMessage(interactions('flowerLeft'));
      } else if (!result.inserted) {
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
      const parsed = commentCreateSchema.safeParse({ tomb_id: selectedTomb.id, body: note, locale });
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

  function onMove(position: ScenePosition, facing: SceneDirection) {
    playerRef.current = position;
    directionRef.current = facing;
    setPlayer(position);
    setDirection(facing);
    if (!showAvatar) {
      encounterStateRef.current = { ...encounterStateRef.current, position: { ...position } };
      return;
    }
    const result = advanceEncounter(encounterStateRef.current, {
      position,
      nowMs: Date.now(),
      zones: roomZones,
      definitions: roomEvents,
    });
    encounterStateRef.current = result.state;
    if (result.encounter) {
      const event = result.encounter.event;
      const specialKind = event.kind === 'ghost' ? SPECIAL_GHOST_EVENTS[event.id] : undefined;
      const nearestTomb = specialKind
        ? tombs.reduce<{ tomb: GardenTomb; distance: number } | null>((closest, tomb) => {
          const distance = Math.hypot(tomb.plot_x - result.encounter!.position.x, tomb.plot_z - result.encounter!.position.z);
          return !closest || distance < closest.distance ? { tomb, distance } : closest;
        }, null)
        : null;
      const useSpecial = Boolean(nearestTomb && nearestTomb.distance < 3.8);
      const sceneKind = useSpecial && specialKind ? specialKind : event.kind;
      const scenePosition = useSpecial && nearestTomb
        ? { x: nearestTomb.tomb.plot_x + .58, z: nearestTomb.tomb.plot_z + .38 }
        : result.encounter.position;
      const specialText = sceneKind === 'mourner'
        ? { title: t('events.mournerTitle'), body: t('events.mournerBody') }
        : sceneKind === 'watcher'
          ? { title: t('events.watcherTitle'), body: t('events.watcherBody') }
          : null;
      setActiveEncounter({
        scene: {
          kind: sceneKind,
          x: scenePosition.x,
          z: scenePosition.z,
          ...(useSpecial && nearestTomb ? { focus: { x: nearestTomb.tomb.plot_x, z: nearestTomb.tomb.plot_z } } : {}),
        },
        title: specialText?.title ?? (locale === 'es' ? event.title_es : event.title_en),
        body: specialText?.body ?? (locale === 'es' ? event.body_es : event.body_en),
        durationSeconds: event.duration_seconds,
      });
    }
  }

  function selectTomb(id: string) {
    setSelectedId(id);
    setNote('');
    setActionMessage('');
    setNoteMessage('');
  }

  function activateTour() {
    setTourStep(0);
    setShowAvatar(true);
  }

  function finishTour() {
    try {
      window.localStorage.setItem(TOUR_STORAGE_KEY, 'done');
    } catch {
      // The tour still closes when browser storage is unavailable.
    }
    setTourStep(null);
  }

  function joinRoom(slug: string) {
    if (slug === roomSlug || !rooms.some((room) => room.slug === slug && room.enabled)) return;
    channelRef.current = null;
    setNetwork('connecting');
    setRemoteVisitors([]);
    remoteAppearanceRef.current.clear();
    setTouchDirections([]);
    setVisitorCount(0);
    setSelectedId(null);
    setNearbyId(null);
    setActiveEncounter(null);
    encounterStateRef.current = createEncounterState();
    setRoomSlug(slug);
  }

  function sendEmote(emote: GardenEmote) {
    const now = clockRef.current;
    const emoteCooldown = Math.max(2500, Math.ceil((visitorCount * visitorCount * 1000) / 5));
    if (now - lastEmoteAtRef.current < emoteCooldown) return;
    lastEmoteAtRef.current = now;
    setActiveEmote(emote);
    if (emoteTimeoutRef.current !== null) window.clearTimeout(emoteTimeoutRef.current);
    emoteTimeoutRef.current = window.setTimeout(() => setActiveEmote(null), 1800);
    if (!visitorId || network !== 'connected' || !showAvatar) return;
    const current = playerRef.current;
    void channelRef.current?.send({
      type: 'broadcast',
      event: 'avatar_emote',
      payload: {
        visitor_id: visitorId,
        x: Math.round(current.x * 10) / 10,
        z: Math.round(current.z * 10) / 10,
        heading: directionRef.current,
        emote,
      },
    }).catch(() => undefined);
  }

  function chooseAppearance(value: number) {
    if (!isAppearance(value)) return;
    appearanceChangedRef.current = true;
    appearanceRef.current = value;
    setAppearance(value);
    setAppearanceOpen(false);
    if (visitorId && network === 'connected') {
      void channelRef.current?.track({ online: true, appearance: value });
    }
  }

  function visitTomb(tomb: GardenTomb) {
    selectTomb(tomb.id);
    setDirectoryOpen(false);
    setDirection('south');
    const next = {
      x: Math.max(0, Math.min(maxX, tomb.plot_x)),
      z: Math.max(0, Math.min(maxZ, tomb.plot_z + 0.45)),
    };
    playerRef.current = next;
    setPlayer(next);
    encounterStateRef.current = { ...encounterStateRef.current, position: next };
  }

  function startTouchMove(event: ReactPointerEvent<HTMLButtonElement>, facing: SceneDirection) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setTouchDirections((current) => current.includes(facing) ? current : [...current, facing]);
  }

  function stopTouchMove(facing: SceneDirection) {
    setTouchDirections((current) => current.filter((direction) => direction !== facing));
  }

  const tourContent = tourData;
  const visitorList: SceneVisitor[] = remoteVisitors.map(({ visitorId: id, x, z, direction: facing, tone, emote }) => ({
    visitorId: id,
    x,
    z,
    direction: facing,
    tone,
    emote,
  }));
  const ambienceLabels = {
    period: {
      dawn: t('ambience.dawn'), day: t('ambience.day'), dusk: t('ambience.dusk'), night: t('ambience.night'),
    }[ambience.period],
    season: {
      spring: t('ambience.spring'), summer: t('ambience.summer'), autumn: t('ambience.autumn'), winter: t('ambience.winter'),
    }[ambience.season],
    weather: ambience.weather === 'rain' ? t('ambience.rain') : t('ambience.clear'),
  };
  const ambienceGlyph = ambience.weather === 'rain'
    ? '🌧️'
    : ambience.period === 'night'
      ? '🌙'
      : ambience.season === 'autumn'
        ? '🍂'
        : ambience.season === 'winter'
          ? '❄️'
          : ambience.season === 'spring'
            ? '🌸'
            : '☀️';

  return (
    <section className={styles.root} aria-label={t('mapLabel')}>
      <h1 className="sr-only">{t('title')}</h1>
      <HD2DScene
        key={roomSlug}
        tombs={tombs}
        roomSlug={roomSlug}
        player={player}
        direction={direction}
        tone={appearance}
        emote={activeEmote}
        visitors={visitorList}
        ambience={ambience}
        flowerMomentId={flowerMomentId}
        showAvatar={showAvatar}
        paused={Boolean(tourStep !== null || activeEncounter || directoryOpen || roomPickerOpen || selectedTomb)}
        touchDirections={touchDirections}
        selectedId={selectedTombId}
        encounter={eventEncounter}
        onMove={onMove}
        onSelect={selectTomb}
        onInteract={selectTomb}
        onNearbyChange={setNearbyId}
        onUnavailable={() => setSceneUnavailable(true)}
      />

      <header className={styles.topbar}>
        <div className={styles.topActions}>
          <Link className={styles.button} href="/">{t('backToGraveyard')}</Link>
          <span className={styles.brand} aria-hidden="true">{rooms.find((room) => room.slug === roomSlug)?.[locale === 'es' ? 'name_es' : 'name_en']}</span>
          <span className={styles.ambiencePill} aria-label={t('ambience.summary', ambienceLabels)}>
            <span aria-hidden="true">{ambienceGlyph}</span>
            <span className={styles.ambienceText}>{ambienceLabels.period} · {ambienceLabels.season} · {ambienceLabels.weather}</span>
          </span>
        </div>
        <div className={styles.rightActions}>
          <p className={styles.status} role="status">
            <span className={network === 'connected' ? styles.statusDotOn : styles.statusDot} aria-hidden="true" />
            {t(network)}
            <span className={styles.visitorCount}>{t('visitorCount', { count: visitorCount })}</span>
          </p>
          <button type="button" className={styles.button} onClick={() => setRoomPickerOpen(true)}>{t('roomsButton')}</button>
          <button
            type="button"
            className={`${styles.button} ${styles.appearanceToggle}`}
            aria-label={t('appearance.button')}
            aria-haspopup="dialog"
            aria-expanded={appearanceOpen}
            aria-controls="garden-appearance-panel"
            onClick={() => setAppearanceOpen((open) => !open)}
          >
            <span aria-hidden="true">🎨</span><span className={styles.appearanceLabel}>{t('appearance.button')}</span>
          </button>
          <button type="button" className={styles.button} onClick={activateTour}>{t('tourButton')}</button>
          <button
            type="button"
            className={styles.primaryButton}
            aria-label={`${t('modeDescription')}: ${showAvatar ? t('viewMode') : t('exploreMode')}`}
            onClick={() => setShowAvatar((value) => !value)}
          >
            {showAvatar ? t('viewMode') : t('exploreMode')}
          </button>
        </div>
        {appearanceOpen && (
          <aside
            id="garden-appearance-panel"
            className={styles.appearancePanel}
            role="dialog"
            aria-label={t('appearance.title')}
            onKeyDown={(event) => { if (event.key === 'Escape') setAppearanceOpen(false); }}
          >
            <div className={styles.appearanceHeader}>
              <div>
                <h2>{t('appearance.title')}</h2>
                <p>{t('appearance.description')}</p>
              </div>
              <button type="button" className={styles.closeButton} aria-label={t('appearance.close')} onClick={() => setAppearanceOpen(false)}>×</button>
            </div>
            <div className={styles.appearanceOptions} role="radiogroup" aria-label={t('appearance.title')}>
              {APPEARANCE_OPTIONS.map((option) => (
                <button
                  key={option}
                  type="button"
                  className={styles.appearanceOption}
                  role="radio"
                  aria-checked={appearance === option}
                  onClick={() => chooseAppearance(option)}
                >
                  <span className={styles.appearanceSwatch} style={{ backgroundColor: APPEARANCE_SWATCHES[option] }} aria-hidden="true" />
                  <span>{t(APPEARANCE_LABELS[option])}</span>
                </button>
              ))}
            </div>
          </aside>
        )}
      </header>

      {sceneUnavailable ? (
        <p className={styles.empty} role="status">{t('sceneFallback')}</p>
      ) : null}
      {tombs.length === 0 && <p className={styles.empty}>{t('empty')}</p>}

      <div className={styles.bottomBar}>
          <div className={styles.movementPad} role="group" aria-label={t(showAvatar ? 'movementLabel' : 'viewMovementLabel')}>
            {([
              ['north', '↑', 'moveNorth', styles.directionNorth],
              ['west', '←', 'moveWest', styles.directionWest],
              ['south', '↓', 'moveSouth', styles.directionSouth],
              ['east', '→', 'moveEast', styles.directionEast],
            ] as const).map(([facing, icon, label, positionClass]) => (
              <button
                key={facing}
                type="button"
                className={`${styles.directionButton} ${positionClass}`}
                aria-label={t(label)}
                onPointerDown={(event) => startTouchMove(event, facing)}
                onPointerUp={() => stopTouchMove(facing)}
                onPointerCancel={() => stopTouchMove(facing)}
                onLostPointerCapture={() => stopTouchMove(facing)}
              >{icon}</button>
            ))}
          </div>
          <div className={styles.bottomActions}>
            <button type="button" className={styles.button} onClick={() => setDirectoryOpen((open) => !open)}>{t('directoryButton')}</button>
            {showAvatar && (
              <div className={styles.emoteGroup} role="group" aria-label={t('emotes.label')}>
                {EMOTES.map((emote) => (
                  <button
                    key={emote}
                    type="button"
                    className={styles.emoteButton}
                    aria-label={t(EMOTE_LABELS[emote])}
                    title={t(EMOTE_LABELS[emote])}
                    onClick={() => sendEmote(emote)}
                  >{EMOTE_GLYPHS[emote]}</button>
                ))}
              </div>
            )}
          </div>
      </div>

      {nearbyTomb && !selectedTomb && !tourStep && !activeEncounter && (
        <div className={styles.nearby}>
          <span>{t('nearbyPrompt', { name: nearbyTomb.project_name })}</span>
          <button type="button" className={styles.primaryButton} onClick={() => selectTomb(nearbyTomb.id)}>{t('interact')}</button>
        </div>
      )}
      {!nearbyTomb && !selectedTomb && !tourStep && !activeEncounter && (
        <p className={styles.hint}>{t('touchHelp')}</p>
      )}

      {selectedTomb && <TombStele key={selectedTomb.id} tomb={selectedTomb} />}

      {selectedTomb && (
        <aside className={styles.detailsPanel} aria-label={t('selected')}>
          <div className={styles.panelHeader}>
            <div>
              <p className={styles.eyebrow}>{t('selected')}</p>
              <h2 aria-live="polite" aria-atomic="true">{selectedTomb.project_name}</h2>
            </div>
            <button type="button" className={styles.closeButton} aria-label={t('closeDetails')} onClick={() => setSelectedId(null)}>×</button>
          </div>
          <div className={styles.story} lang={selectedTomb.locale}>
            {selectedTomb.memorable && <blockquote className={styles.memorable}>{selectedTomb.memorable}</blockquote>}
            {selectedTomb.description && <p>{selectedTomb.description}</p>}
          </div>
          <p className={styles.counts} aria-live="polite">
            {interactions('counts', { candles: selectedTomb.candle_count, flowers: selectedTomb.flower_count })}
          </p>
          <section className={styles.section} aria-labelledby="garden-offerings-heading">
            <h3 id="garden-offerings-heading">{t('offeringsHeading')}</h3>
            <div className={styles.offerings}>
              {REACTIONS.map((kind) => (
                <button key={kind} type="button" className={styles.button} disabled={busyAction !== null} onClick={() => void leaveOffering(kind)}>
                  {busyAction === kind ? interactions('working') : t(kind)}
                </button>
              ))}
            </div>
            <p className={styles.feedback} role="status" aria-live="polite">{actionMessage}</p>
          </section>
          <form className={styles.noteForm} onSubmit={(event) => void leaveNote(event)}>
            <h3>{t('noteHeading')}</h3>
            <label htmlFor="garden-note">{t('noteLabel')}</label>
            <textarea id="garden-note" value={note} onChange={(event) => setNote(event.currentTarget.value)} rows={3} maxLength={500} required placeholder={commentsText('bodyPlaceholder')} />
            <button type="submit" className={styles.primaryButton} disabled={busyAction !== null || note.trim().length === 0}>
              {busyAction === 'note' ? t('noteSending') : t('noteSubmit')}
            </button>
            <p className={styles.feedback} role="status" aria-live="polite">{noteMessage}</p>
          </form>
          <section className={styles.section} aria-labelledby="garden-notes-heading">
            <h3 id="garden-notes-heading">{t('notesHeading')}</h3>
            {commentsLoading ? (
              <p className={styles.muted}>{commentsText('sending')}</p>
            ) : comments.length === 0 ? (
              <p className={styles.muted}>{t('noNotes')}</p>
            ) : (
              <ul className={styles.notesList}>
                {comments.map((comment) => (
                  <li key={comment.id} lang={comment.locale}>
                    {comment.moderation_status === 'flagged' ? (
                      <details>
                        <summary>{graveText('flagged')}</summary>
                        <p>{comment.body}</p>
                      </details>
                    ) : comment.body}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <Link className={styles.button} href={`/t/${selectedTomb.slug}`}>{t('viewGrave')}</Link>
        </aside>
      )}

      {directoryOpen && (
        <aside className={styles.directoryPanel} aria-label={t('directoryTitle', { count: tombs.length })}>
          <div className={styles.panelHeader}>
            <div>
              <p className={styles.eyebrow}>{t('directoryHelp')}</p>
              <h2>{t('directoryTitle', { count: tombs.length })}</h2>
            </div>
            <button type="button" className={styles.closeButton} aria-label={t('directoryClose')} onClick={() => setDirectoryOpen(false)}>×</button>
          </div>
          <ol className={styles.graveList}>
            {tombs.map((tomb) => (
              <li key={tomb.id}>
                <button type="button" onClick={() => visitTomb(tomb)}>{tomb.project_name}</button>
              </li>
            ))}
          </ol>
        </aside>
      )}

      {activeEncounter && (
        <article className={styles.eventCard} aria-live="polite" aria-labelledby="garden-event-title">
          <p className={styles.eyebrow}>{t('events.title')}</p>
          <h2 id="garden-event-title">{activeEncounter.title}</h2>
          <p>{activeEncounter.body}</p>
          <button type="button" className={styles.button} onClick={() => setActiveEncounter(null)}>{t('eventDismiss')}</button>
        </article>
      )}

      {tourStep !== null && (
        <dialog
          ref={tourDialogRef}
          className={styles.tourScrim}
          aria-labelledby="garden-tour-title"
          aria-describedby="garden-tour-body"
          onCancel={(event) => { event.preventDefault(); finishTour(); }}
        >
          <section className={styles.tourPanel}>
            <p className={styles.eyebrow}>{t('tour.stepLabel', { step: tourStep + 1, total: TOUR_STEPS.length })}</p>
            <h2 id="garden-tour-title">{tourStep === 0 ? t('tour.title') : tourContent.title}</h2>
            <p id="garden-tour-body">{tourContent.body}</p>
            <div className={styles.tourActions}>
              <button type="button" className={styles.quietButton} onClick={finishTour}>{t('tour.skip')}</button>
              <div className={styles.bottomActions}>
                {tourStep > 0 && <button type="button" className={styles.button} onClick={() => setTourStep((step) => Math.max(0, (step ?? 0) - 1))}>{t('tour.back')}</button>}
                {tourStep < TOUR_STEPS.length - 1 ? (
                  <button type="button" className={styles.primaryButton} onClick={() => setTourStep((step) => Math.min(TOUR_STEPS.length - 1, (step ?? 0) + 1))}>{t('tour.next')}</button>
                ) : (
                  <button type="button" className={styles.primaryButton} onClick={finishTour}>{t('tour.finish')}</button>
                )}
              </div>
            </div>
          </section>
        </dialog>
      )}

      {roomPickerOpen && (
        <RoomSelector
          rooms={rooms}
          currentRoomId={roomSlug}
          onlineCount={visitorCount}
          onJoin={joinRoom}
          onClose={() => setRoomPickerOpen(false)}
        />
      )}
    </section>
  );
}
