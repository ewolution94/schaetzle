<script lang="ts">
  // The time bar's fill: an animation as long as the round, begun as far in as the round is. Worked out once,
  // when it appears: a new delay on a running animation makes the bar jump ahead of the clock beside it.
  // `important`: under reduced motion every animation is cut to nothing, which showed the bar empty at once; how much
  // time is left is not decoration.
  import { untrack } from 'svelte';
  import type { Room } from '../lib/room.svelte';

  let { room, endsAt, total }: { room: Room; endsAt: number; total: number } = $props();
  const [duration, elapsed] = untrack(() => [total, Math.max(0, total - room.left(endsAt))]);
</script>

<span style:animation-duration|important="{duration}ms" style:animation-delay="-{elapsed}ms"></span>

<style>
  span {
    display: block;
    height: 100%;
    background: var(--red);
    border-radius: inherit;
    transform-origin: left;
    animation-name: drain;
    animation-timing-function: linear;
    animation-fill-mode: both;
  }
  @keyframes drain {
    from {
      transform: scaleX(1);
    }
    to {
      transform: scaleX(0);
    }
  }
</style>
