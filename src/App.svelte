<script lang="ts">
  import { onMount } from 'svelte';
  import { api, ApiError, CODE, type Config, type Seat } from './lib/api';
  import { Room } from './lib/room.svelte';
  import { forgetSeat, saveName, savedSeat, saveSeat } from './lib/session';
  import { loadCensus } from './lib/census';
  import { TAG_MARK } from './lib/mark';
  import Field from './components/Field.svelte';
  import Bar from './components/Bar.svelte';
  import Home from './components/Home.svelte';
  import Join from './components/Join.svelte';
  import Game from './components/Game.svelte';
  import Footer from './components/Footer.svelte';
  import Screen from './components/Screen.svelte';

  // The whole app is one page. "/" is the start; "/KXPT" is a room, and the link people share;
  // "/KXPT/screen" is that room on the big screen.
  let path = $state(location.pathname);
  const code = $derived(codeFrom(path));
  const screenCode = $derived(screenFrom(path));
  let room: Room | null = $state.raw(null);
  let config: Config | null = $state.raw(null);
  /** Arriving at a room with a saved seat: reclaiming it before anything shows. */
  let reclaiming = $state(false);

  function codeFrom(p: string) {
    const segment = p.replace(/^\/+|\/+$/g, '').toUpperCase();
    return CODE.test(segment) ? segment : null;
  }

  function screenFrom(p: string) {
    const match = /^\/([a-z]{4})\/screen\/?$/i.exec(p);
    return match && CODE.test(match[1].toUpperCase()) ? match[1].toUpperCase() : null;
  }

  function go(to: string, replace = false) {
    if (location.pathname !== to) history[replace ? 'replaceState' : 'pushState'](null, '', to);
    path = to;
  }

  /**
   * Into a room: its stream opens and the screen changes once the first view is there, so the lobby
   * shows whole. Until then the button that asked holds (Folio's track()); `signal` gives up. `here`:
   * still on the page that asked; someone who went Back meanwhile isn't pulled into the room.
   */
  async function enter(seat: Seat, here: () => boolean, signal?: AbortSignal) {
    if (!here()) throw new Error('left');
    const next = new Room(seat);
    next.connect();
    try {
      await next.ready(signal);
      if (!here()) throw new Error('left');
    } catch (error) {
      next.close();
      throw error;
    }
    saveSeat(seat);
    room?.close();
    room = next;
    go(`/${seat.code}`);
  }

  /** A new seat (made or joined), from the page at `from`. */
  async function seated(seat: Seat, name: string, signal: AbortSignal, from: string) {
    saveName(name);
    await enter(seat, () => path === from, signal);
  }

  function leaveRoom() {
    if (room) forgetSeat(room.seat.code);
    room?.close();
    room = null;
    go('/');
  }

  /** Removed from a room (kicked, or gone too long in the lobby): drop the seat and ask for a name again. */
  function rejoin() {
    if (room) forgetSeat(room.seat.code);
    room?.close();
    room = null;
  }

  /**
   * Coming back to a room's link: take the saved seat again (the server checks it). Only its word that
   * the room or the seat is gone gives the seat up; with a slow network, or Cloudflare in trouble, the
   * seat is still there, so it asks again after a moment (the effect below).
   */
  async function reclaim(c: string) {
    const seat = savedSeat(c);
    if (!seat) return;
    reclaiming = true;
    try {
      const ready = new AbortController();
      const timer = setTimeout(() => ready.abort(), 15_000);
      await enter(await api.join(c, '', null, seat.token, undefined, ready.signal), () => code === c, ready.signal).finally(() => clearTimeout(timer));
    } catch (error) {
      if (error instanceof ApiError && (error.code === 'no-room' || error.code === 'no-player')) forgetSeat(c);
      else if (code === c) await new Promise((r) => setTimeout(r, 1500));
    } finally {
      reclaiming = false;
    }
  }

  $effect(() => {
    // Leaving a room by navigating (back button) closes its stream.
    if (room && room.seat.code !== code) {
      room.close();
      room = null;
    }
    if (code && !room && !reclaiming) void reclaim(code);
  });

  onMount(() => {
    // An unknown path (an old link, a typo) is the start page.
    if (!code && !screenCode && path !== '/') go('/', true);
    const onPop = () => (path = location.pathname);
    addEventListener('popstate', onPop);
    api.config().then((c) => (config = c), () => {});
    loadCensus();
    return () => removeEventListener('popstate', onPop);
  });
</script>

<Field />
{#if screenCode}
  {#key screenCode}
    <Screen code={screenCode} />
  {/key}
{:else}
<Bar code={room ? room.seat.code : null} {room} onleave={leaveRoom} />

{#if reclaiming}<ewo-connection state="connecting"><span slot="mark">{@html TAG_MARK}</span></ewo-connection>{/if}

<main>
  {#if room}
    <Game {room} onleave={leaveRoom} onrejoin={rejoin} />
  {:else if code}
    {#if !reclaiming}
      <Join
        {code}
        onjoin={(seat, name, signal) => seated(seat, name, signal, path)}
        onback={() => go('/')}
      />
    {/if}
  {:else}
    <Home
      demo={config?.demo ?? false}
      oncreate={(seat, name, signal) => seated(seat, name, signal, path)}
      onjoin={(c) => go(`/${c}`)}
    />
  {/if}
</main>

<Footer />
{/if}

<style>
  main {
    position: relative;
    z-index: 1;
    max-width: var(--page);
    min-height: calc(100dvh - var(--bar-h) - 120px);
    margin: 0 auto;
    padding: 8px var(--gutter) 48px;
  }

  /* In the browser (not installed), Safari's toolbar floats over the bottom of the page. */
  @media not (display-mode: standalone) {
    @supports (-webkit-touch-callout: none) {
      main {
        padding-bottom: 96px;
      }
    }
  }
</style>
