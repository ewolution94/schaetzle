// The game over HTTP, on Folio's shared room API (vendor/ewo/server/room-api.mjs): the routes, body
// limits, errors and the event stream are there; here is what's Schätzle's.
//
// The actions a page posts to /api/rooms/:code/<action>, with its token in `x-schaetzle-token`: settings,
// start, guess, joker, skip, next, rematch, team, shuffle, kick, leave, avatar, end.
//
// The stream's events have no name: each is the room as this page may see it; without `p`, as the big
// screen (/:code/screen) may.

import { GameError, ROUND_CHOICES, SECOND_CHOICES, JOKER_CHOICES, MODES, TEAM_CHOICES, DEFAULT_SETTINGS } from './game.mjs';
import { PRICES, THEME_KEYS } from './items/themes.mjs';
import { createRoomApi } from '../vendor/ewo/server/room-api.mjs';

/**
 * @param {{ games: ReturnType<typeof import('./game.mjs').createGames>, demo: boolean }} options
 */
export function createApi({ games, demo }) {
  return createRoomApi({
    games,
    token: 'x-schaetzle-token',
    errors: [GameError],
    limit: 4096,
    named: false,
    config: () => ({
      demo,
      themes: THEME_KEYS,
      prices: Object.keys(PRICES),
      rounds: ROUND_CHOICES,
      seconds: SECOND_CHOICES,
      jokers: JOKER_CHOICES,
      modes: MODES,
      teams: TEAM_CHOICES,
      defaults: DEFAULT_SETTINGS,
    }),
  });
}
