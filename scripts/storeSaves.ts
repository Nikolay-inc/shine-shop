// The saves behind the store pictures (11.2): each is a real game of a certain age, put together by the game's own
// rules (src/core), so the pictures show only what a player can have.
import {
  createState, currentDisplayItem, dayOf, decorVariants, defaultProfile, DECOR_SLOTS, FURNITURE, HALLS, ITEMS, introTip, placeDecor, putOnDisplay, SAVE_VERSION, tickOrders, TIP_GOAL, TIP_HAND, TIP_HELPERS, TIP_SHOP, TIP_SHOP_START,
  upgradeFurniture, type GameState, type RarityId, type SaveData,
} from '../src/core';

export type Shot = 'clean' | 'finish' | 'shop' | 'album' | 'helpers';

const RARE: Record<string, RarityId> = { watch: 'rare', teacup: 'epic', goblet: 'rare', teapot: 'epic', kettle: 'rare', lantern: 'epic', mantelclock: 'epic', compass: 'rare', horse: 'rare', microscope: 'rare', camera: 'epic', brassvase: 'rare' };

/** A game with `restored` items behind it: every item open by then is in the album. */
function game(now: number, restored: number, coins: number, shine: number): GameState {
  const s = createState(20261224);
  Object.assign(s, { restored, freeRestore: false, freeTool: false, freeOrder: false });
  for (const it of ITEMS) if (it.unlockAt < restored) s.album[it.id] = { count: 1 + ((it.price * 7) % 4), best: RARE[it.id] ?? 'common', golden: it.id === 'watch' ? 1 : 0 };
  s.economy = { coins, shine };
  s.stats.coinsEarned = coins * 6;
  s.stats.sessions = 9;
  s.daily = { ...s.daily, step: 3, last: dayOf(now), claims: 3 };
  return s;
}

const current = (s: GameState, itemId: string, rarity: RarityId) => (s.current = { itemId, rarity, golden: false, n: s.restored + 1, done: false, newCard: false });

/** Buys with money lent for the purchase: the rules decide what is allowed, the wallet in the picture stays. */
function lent(s: GameState, run: () => void) {
  const own = { ...s.economy };
  s.economy = { coins: 1e9, shine: 1e9 };
  run();
  s.economy = own;
}

export function saveFor(shot: Shot, now: number): SaveData {
  let s: GameState;
  if (shot === 'clean') {
    s = game(now, 29, 268, 46);
    Object.assign(s, { toolsOwned: ['sponge', 'brush'], tool: 'brush', toolLevels: { brush: 3 }, helpers: { ...s.helpers, bench: 3 } });
    current(s, 'watch', 'rare');
  } else if (shot === 'finish') {
    s = game(now, 14, 168, 31);
    Object.assign(s, { toolsOwned: ['sponge', 'brush'], tool: 'brush', helpers: { ...s.helpers, bench: 1 } });
    delete s.album.goblet; // the window shows the new card
    current(s, 'goblet', 'epic');
  } else {
    s = game(now, 162, 18_460, 214);
    Object.assign(s, { toolsOwned: ['sponge', 'brush', 'washer', 'laser', 'putty'], tool: 'laser', toolLevels: { brush: 5, washer: 5, laser: 3 }, helpers: { bench: 9, bath: 7, polisher: 5, blaster: 2 }, reputation: 96, repTierPaid: 4 });
    lent(s, () => {
      // nearly everything is a master's work; a few pieces still wait for the player
      FURNITURE.forEach((f, i) => {
        for (let tier = 0; tier < (i % 8 === 6 ? 1 : i % 8 === 3 ? 2 : 3); tier++) upgradeFurniture(s, f.id);
      });
      HALLS.forEach((h, k) => {
        for (let slot = 0; slot < DECOR_SLOTS; slot++) placeDecor(s, h.id, slot, decorVariants(slot)[(slot + k + 1) % decorVariants(slot).length]);
      });
      ['watch', 'teapot', 'lantern', 'goblet', 'microscope', 'horse', 'kettle', 'compass', 'mantelclock', 'teacup', 'camera', 'brassvase'].forEach((id, place) => {
        s.current = { itemId: id, rarity: RARE[id] ?? 'common', golden: false, n: 150, done: true };
        if (currentDisplayItem(s)) putOnDisplay(s, place);
      });
    });
    tickOrders(s, 1);
    current(s, 'camera', 'rare');
  }
  const layers = ['dust', 'rust', 'web', 'sticker', 'crack', 'polish'];
  const profile = { ...defaultProfile(), avatar: 'owl', muted: true, tipsSeen: [TIP_HAND, TIP_GOAL, TIP_HELPERS, TIP_SHOP_START, TIP_SHOP, ...layers.map(introTip)] } as SaveData['profile'];
  return { version: SAVE_VERSION, playerId: '00000000-0000-4000-8000-000000000000', lastSeen: now, createdAt: now - 9 * 86_400_000, profile, state: s, events: [] };
}
