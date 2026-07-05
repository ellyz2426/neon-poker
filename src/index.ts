import {
  World,
  createSystem,
  PanelUI,
  PanelDocument,
  UIKitDocument,
  UIKit,
  Follower,
  ScreenSpace,
  InputComponent,
  eq,
} from '@iwsdk/core';

import {
  Mesh,
  BoxGeometry,
  SphereGeometry,
  CylinderGeometry,
  MeshBasicMaterial,
  MeshStandardMaterial,
  LineSegments,
  EdgesGeometry,
  LineBasicMaterial,
  GridHelper,
  AmbientLight,
  DirectionalLight,
  PointLight,
  Group,
  Vector3,
  Color,
  Fog,
  AdditiveBlending,
  TorusGeometry,

} from '@iwsdk/core';

// ===================== TYPES =====================
type GameState = 'title' | 'mode_select' | 'playing' | 'paused' | 'gameover' | 'countdown' | 'leaderboard' | 'achievements' | 'settings' | 'stats' | 'help';
type BetRound = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
type PlayerAction = 'fold' | 'check' | 'call' | 'raise' | 'allin';
type AIStyle = 'tight' | 'aggressive' | 'loose' | 'balanced' | 'wild';

interface Card { suit: number; rank: number; }
interface HandResult { rank: number; name: string; cards: number[]; kickers: number[]; }
interface PokerPlayer {
  id: number;
  name: string;
  chips: number;
  hand: Card[];
  folded: boolean;
  allIn: boolean;
  bet: number;
  totalBet: number;
  style: AIStyle;
  isHuman: boolean;
  seatIndex: number;
}
interface Achievement { id: string; name: string; desc: string; unlocked: boolean; }
interface LeaderEntry { chips: number; mode: string; date: string; hands: number; }

// ===================== CONSTANTS =====================
const SUITS = ['s', 'h', 'd', 'c'];
const SUIT_SYMBOLS = ['[S]', '[H]', '[D]', '[C]'];
const RANK_NAMES = ['2','3','4','5','6','7','8','9','T','J','Q','K','A'];
const HAND_NAMES = ['High Card','One Pair','Two Pair','Three of a Kind','Straight','Flush','Full House','Four of a Kind','Straight Flush','Royal Flush'];

const THEMES: Record<string, Record<string, string>> = {
  'Neon Holodeck': { grid: '#00ffff', accent: '#00ffff', bg: '#000a0f', fog: '#000a0f', wall: '#003344', table: '#004455', felt: '#006666', chip: '#00ffff' },
  'Crimson Casino': { grid: '#ff3333', accent: '#ff3333', bg: '#0f0000', fog: '#0f0000', wall: '#440000', table: '#441111', felt: '#661111', chip: '#ff3333' },
  'Royal Gold': { grid: '#ffcc00', accent: '#ffcc00', bg: '#0a0800', fog: '#0a0800', wall: '#332200', table: '#443300', felt: '#554400', chip: '#ffcc00' },
  'Emerald Table': { grid: '#33ff33', accent: '#33ff33', bg: '#000f00', fog: '#000f00', wall: '#003300', table: '#114411', felt: '#116611', chip: '#33ff33' },
  'Ultra Violet': { grid: '#aa33ff', accent: '#aa33ff', bg: '#05000f', fog: '#05000f', wall: '#220044', table: '#331155', felt: '#442266', chip: '#aa33ff' },
};

const MODES = [
  { id: 'cash', name: 'Cash Game', desc: 'Classic poker, buy-in $1000' },
  { id: 'tournament', name: 'Tournament', desc: 'Escalating blinds, last one standing' },
  { id: 'headsup', name: 'Heads-Up', desc: '1v1 showdown' },
  { id: 'quick', name: 'Quick Play', desc: 'Fast blinds, 10 hands' },
  { id: 'daily', name: 'Daily Challenge', desc: 'Seeded daily scenario' },
  { id: 'practice', name: 'Practice', desc: 'Learn with hints' },
];

const AI_NAMES: { name: string; style: AIStyle }[] = [
  { name: 'ACE', style: 'tight' },
  { name: 'BLAZE', style: 'aggressive' },
  { name: 'LUNA', style: 'loose' },
  { name: 'NOVA', style: 'balanced' },
  { name: 'JINX', style: 'wild' },
];

// ===================== CARD UTILITIES =====================
function cardStr(c: Card): string {
  return RANK_NAMES[c.rank] + SUIT_SYMBOLS[c.suit];
}

function makeDeck(): Card[] {
  const d: Card[] = [];
  for (let s = 0; s < 4; s++) for (let r = 0; r < 13; r++) d.push({ suit: s, rank: r });
  return d;
}

function shuffleDeck(arr: Card[]): Card[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ===================== HAND EVALUATION =====================
function evaluate5(cards: Card[]): HandResult {
  const ranks = cards.map(c => c.rank).sort((a, b) => b - a);
  const suits = cards.map(c => c.suit);
  const isFlush = suits.every(s => s === suits[0]);
  let isStraight = false;
  let straightHigh = -1;
  const uniqueRanks = [...new Set(ranks)].sort((a, b) => b - a);
  if (uniqueRanks.length >= 5) {
    for (let i = 0; i <= uniqueRanks.length - 5; i++) {
      if (uniqueRanks[i] - uniqueRanks[i + 4] === 4) { isStraight = true; straightHigh = uniqueRanks[i]; break; }
    }
    if (!isStraight && uniqueRanks.includes(12) && uniqueRanks.includes(0) && uniqueRanks.includes(1) && uniqueRanks.includes(2) && uniqueRanks.includes(3)) {
      isStraight = true; straightHigh = 3;
    }
  }
  const counts: Record<number, number> = {};
  for (const r of ranks) counts[r] = (counts[r] || 0) + 1;
  const groups = Object.entries(counts).map(([r, c]) => ({ rank: +r, count: c })).sort((a, b) => b.count - a.count || b.rank - a.rank);

  if (isFlush && isStraight) return straightHigh === 12 ? { rank: 9, name: 'Royal Flush', cards: [straightHigh], kickers: [] } : { rank: 8, name: 'Straight Flush', cards: [straightHigh], kickers: [] };
  if (groups[0].count === 4) return { rank: 7, name: 'Four of a Kind', cards: [groups[0].rank], kickers: [groups[1].rank] };
  if (groups[0].count === 3 && groups.length > 1 && groups[1].count === 2) return { rank: 6, name: 'Full House', cards: [groups[0].rank, groups[1].rank], kickers: [] };
  if (isFlush) return { rank: 5, name: 'Flush', cards: ranks.slice(0, 5), kickers: [] };
  if (isStraight) return { rank: 4, name: 'Straight', cards: [straightHigh], kickers: [] };
  if (groups[0].count === 3) return { rank: 3, name: 'Three of a Kind', cards: [groups[0].rank], kickers: ranks.filter(r => r !== groups[0].rank).slice(0, 2) };
  if (groups[0].count === 2 && groups.length > 1 && groups[1].count === 2) {
    const kicker = ranks.find(r => r !== groups[0].rank && r !== groups[1].rank)!;
    return { rank: 2, name: 'Two Pair', cards: [groups[0].rank, groups[1].rank], kickers: [kicker] };
  }
  if (groups[0].count === 2) return { rank: 1, name: 'One Pair', cards: [groups[0].rank], kickers: ranks.filter(r => r !== groups[0].rank).slice(0, 3) };
  return { rank: 0, name: 'High Card', cards: [ranks[0]], kickers: ranks.slice(1, 5) };
}

function bestHand(holeCards: Card[], community: Card[]): HandResult {
  const all = [...holeCards, ...community];
  let best: HandResult = { rank: -1, name: '', cards: [], kickers: [] };
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) for (let k = j + 1; k < all.length; k++) for (let l = k + 1; l < all.length; l++) for (let m = l + 1; m < all.length; m++) {
    const hand = evaluate5([all[i], all[j], all[k], all[l], all[m]]);
    if (compareHands(hand, best) > 0) best = hand;
  }
  return best;
}

function compareHands(a: HandResult, b: HandResult): number {
  if (a.rank !== b.rank) return a.rank - b.rank;
  for (let i = 0; i < Math.max(a.cards.length, b.cards.length); i++) if ((a.cards[i] || 0) !== (b.cards[i] || 0)) return (a.cards[i] || 0) - (b.cards[i] || 0);
  for (let i = 0; i < Math.max(a.kickers.length, b.kickers.length); i++) if ((a.kickers[i] || 0) !== (b.kickers[i] || 0)) return (a.kickers[i] || 0) - (b.kickers[i] || 0);
  return 0;
}

// ===================== AI ENGINE =====================
function preflopStrength(hand: Card[]): number {
  const r1 = hand[0].rank, r2 = hand[1].rank;
  const hi = Math.max(r1, r2), lo = Math.min(r1, r2);
  const paired = r1 === r2;
  const suited = hand[0].suit === hand[1].suit;
  let score = 0;
  if (paired) score = 50 + hi * 3.5;
  else { score = hi * 2 + lo + (suited ? 4 : 0); if (hi - lo <= 2) score += 3; if (hi - lo === 1) score += 2; }
  if (hi >= 10 && lo >= 10) score += 10;
  return Math.min(score / 100, 1);
}

function aiDecide(player: PokerPlayer, community: Card[], pot: number, toCall: number, minRaise: number, bb: number): { action: PlayerAction; amount: number } {
  const strength = community.length >= 3 ? (() => { const h = bestHand(player.hand, community); return (h.rank + 1) / 10; })() : preflopStrength(player.hand);
  const potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;
  const chipRatio = player.chips / (bb * 20);
  let aggression = 0.5, bluffFreq = 0.1, tightness = 0.5;
  switch (player.style) {
    case 'tight': aggression = 0.3; bluffFreq = 0.05; tightness = 0.7; break;
    case 'aggressive': aggression = 0.8; bluffFreq = 0.2; tightness = 0.4; break;
    case 'loose': aggression = 0.5; bluffFreq = 0.15; tightness = 0.2; break;
    case 'balanced': aggression = 0.5; bluffFreq = 0.1; tightness = 0.5; break;
    case 'wild': aggression = 0.9; bluffFreq = 0.35; tightness = 0.1; break;
  }
  const isBluffing = Math.random() < bluffFreq;
  const effectiveStrength = isBluffing ? Math.min(strength + 0.3, 1) : strength;
  if (toCall > 0 && effectiveStrength < tightness * 0.6 && potOdds > 0.4) return { action: 'fold', amount: 0 };
  if ((effectiveStrength > 0.85 && Math.random() < aggression) || (chipRatio < 1 && effectiveStrength > 0.5)) return { action: 'allin', amount: player.chips };
  if (effectiveStrength > 0.6 && Math.random() < aggression) { const ra = Math.min(Math.max(minRaise, Math.floor(pot * (0.5 + Math.random() * 0.5))), player.chips); return { action: 'raise', amount: ra }; }
  if (toCall > 0 && effectiveStrength > tightness * 0.35) { if (toCall <= player.chips) return { action: 'call', amount: toCall }; return { action: 'allin', amount: player.chips }; }
  if (toCall === 0) { if (effectiveStrength > 0.4 && Math.random() < aggression * 0.5) { const ra = Math.min(Math.max(minRaise, Math.floor(pot * 0.5)), player.chips); return { action: 'raise', amount: ra }; } return { action: 'check', amount: 0 }; }
  return { action: 'fold', amount: 0 };
}

// ===================== ACHIEVEMENTS =====================
const ACHIEVEMENTS: Achievement[] = [
  { id: 'first_hand', name: 'First Deal', desc: 'Play your first hand', unlocked: false },
  { id: 'first_win', name: 'Winner', desc: 'Win a hand', unlocked: false },
  { id: 'big_pot', name: 'Big Pot', desc: 'Win a pot over 500', unlocked: false },
  { id: 'bluff_master', name: 'Bluff Master', desc: 'Win with high card', unlocked: false },
  { id: 'pair_up', name: 'Pair Up', desc: 'Win with one pair', unlocked: false },
  { id: 'two_pair', name: 'Double Up', desc: 'Win with two pair', unlocked: false },
  { id: 'trips', name: 'Three of a Kind', desc: 'Win with trips', unlocked: false },
  { id: 'straight', name: 'Straight Shot', desc: 'Win with a straight', unlocked: false },
  { id: 'flush', name: 'Flush Draw', desc: 'Win with a flush', unlocked: false },
  { id: 'full_house', name: 'Full House', desc: 'Win with a full house', unlocked: false },
  { id: 'four_kind', name: 'Quad Damage', desc: 'Win with four of a kind', unlocked: false },
  { id: 'str_flush', name: 'Straight Flush', desc: 'Get a straight flush', unlocked: false },
  { id: 'royal', name: 'ROYAL FLUSH', desc: 'Get a royal flush', unlocked: false },
  { id: 'allin_win', name: 'All-In Hero', desc: 'Win an all-in showdown', unlocked: false },
  { id: 'allin_bluff', name: 'All-In Bluff', desc: 'Everyone folds to your all-in', unlocked: false },
  { id: 'comeback', name: 'Comeback Kid', desc: 'Win after being below 100 chips', unlocked: false },
  { id: 'chip_lead', name: 'Chip Leader', desc: 'Have the most chips at the table', unlocked: false },
  { id: 'broke_ai', name: 'Bust Out', desc: 'Eliminate an AI opponent', unlocked: false },
  { id: 'survivor', name: 'Survivor', desc: 'Play 20 hands in one session', unlocked: false },
  { id: 'marathon', name: 'Marathon', desc: 'Play 50 hands in one session', unlocked: false },
  { id: 'ten_wins', name: 'Hot Streak', desc: 'Win 10 hands total', unlocked: false },
  { id: 'win_streak3', name: 'Streak x3', desc: 'Win 3 hands in a row', unlocked: false },
  { id: 'win_streak5', name: 'Streak x5', desc: 'Win 5 hands in a row', unlocked: false },
  { id: 'fold_master', name: 'Fold Master', desc: 'Fold 10 hands in one session', unlocked: false },
  { id: 'check_raise', name: 'Check-Raise', desc: 'Check then raise in same round', unlocked: false },
  { id: 'slow_play', name: 'Slow Player', desc: 'Check with a monster hand', unlocked: false },
  { id: 'cash_mode', name: 'Cash Player', desc: 'Play a cash game', unlocked: false },
  { id: 'tourney_mode', name: 'Tournament Pro', desc: 'Play a tournament', unlocked: false },
  { id: 'headsup_mode', name: 'Heads-Up Hero', desc: 'Play heads-up', unlocked: false },
  { id: 'quick_mode', name: 'Quick Draw', desc: 'Play quick play', unlocked: false },
  { id: 'daily_mode', name: 'Daily Grinder', desc: 'Play the daily challenge', unlocked: false },
  { id: 'practice_mode', name: 'Student', desc: 'Play practice mode', unlocked: false },
  { id: 'double_up', name: 'Double Up', desc: 'Double your starting chips', unlocked: false },
  { id: 'triple_up', name: 'Triple Up', desc: 'Triple your starting chips', unlocked: false },
  { id: 'high_roller', name: 'High Roller', desc: 'Reach 5000 chips', unlocked: false },
  { id: 'whale', name: 'Whale', desc: 'Reach 10000 chips', unlocked: false },
  { id: 'pocket_aces', name: 'Pocket Aces', desc: 'Get dealt AA', unlocked: false },
  { id: 'pocket_kings', name: 'Cowboys', desc: 'Get dealt KK', unlocked: false },
  { id: 'suited_conn', name: 'Suited Connector', desc: 'Win with suited connectors', unlocked: false },
  { id: 'tourney_win', name: 'Champion', desc: 'Win a tournament', unlocked: false },
];

// ===================== GAME STATE MANAGER =====================
class GameManager {
  state: GameState = 'title';
  mode = 'cash';
  players: PokerPlayer[] = [];
  community: Card[] = [];
  deck: Card[] = [];
  pot = 0;
  sidePots: { amount: number; eligible: number[] }[] = [];
  betRound: BetRound = 'preflop';
  dealerIndex = 0;
  currentPlayerIndex = 0;
  smallBlind = 5;
  bigBlind = 10;
  handCount = 0;
  totalWins = 0;
  winStreak = 0;
  bestStreak = 0;
  foldCount = 0;
  totalHandsPlayed = 0;
  xp = 0;
  level = 1;
  startingChips = 1000;
  theme = 'Neon Holodeck';
  sfxOn = true;
  musicOn = true;
  achievements: Achievement[] = JSON.parse(JSON.stringify(ACHIEVEMENTS));
  leaderboard: LeaderEntry[] = [];
  waitingForPlayer = false;
  lastAction = '';
  playerCheckedThisRound = false;
  toastMsg = '';
  toastTimer = 0;
  countdownVal = 3;
  countdownTimer = 0;
  showdownTimer = 0;
  showdownPhase = false;
  actionTimer = 0;
  aiActionDelay = 0.8;
  tourneyBlindsTimer = 0;
  tourneyBlindsInterval = 120;
  quickHandsLeft = 10;
  humanPlayerBusted = false;
  wasBelow100 = false;

  constructor() { this.loadProgress(); }

  loadProgress() {
    try {
      const d = localStorage.getItem('neon-poker-save');
      if (d) {
        const s = JSON.parse(d);
        if (s.achievements) s.achievements.forEach((a: any) => { const f = this.achievements.find(x => x.id === a.id); if (f) f.unlocked = a.unlocked; });
        if (s.leaderboard) this.leaderboard = s.leaderboard;
        if (s.xp) this.xp = s.xp;
        if (s.level) this.level = s.level;
        if (s.theme) this.theme = s.theme;
        if (s.totalWins) this.totalWins = s.totalWins;
        if (s.totalHandsPlayed) this.totalHandsPlayed = s.totalHandsPlayed;
        if (s.bestStreak) this.bestStreak = s.bestStreak;
      }
    } catch {}
  }

  saveProgress() {
    try {
      localStorage.setItem('neon-poker-save', JSON.stringify({
        achievements: this.achievements, leaderboard: this.leaderboard.slice(0, 20),
        xp: this.xp, level: this.level, theme: this.theme,
        totalWins: this.totalWins, totalHandsPlayed: this.totalHandsPlayed, bestStreak: this.bestStreak,
      }));
    } catch {}
  }

  addXP(amount: number) {
    this.xp += amount;
    const needed = this.level * 100;
    if (this.xp >= needed && this.level < 50) { this.xp -= needed; this.level++; this.showToast('LEVEL UP! Lv.' + this.level); }
  }

  showToast(msg: string) { this.toastMsg = msg; this.toastTimer = 2.5; }

  tryAchievement(id: string) {
    const a = this.achievements.find(x => x.id === id);
    if (a && !a.unlocked) { a.unlocked = true; this.showToast('Achievement: ' + a.name); this.addXP(50); this.saveProgress(); }
  }

  initHand() {
    // Remove busted players (except human - human busted = game over)
    this.players = this.players.filter(p => p.isHuman || p.chips > 0);
    if (this.players.length < 2) { this.state = 'gameover'; return; }

    this.deck = shuffleDeck(makeDeck());
    this.community = [];
    this.pot = 0;
    this.sidePots = [];
    this.betRound = 'preflop';
    this.showdownPhase = false;
    this.showdownTimer = 0;
    this.playerCheckedThisRound = false;
    this.handCount++;
    this.totalHandsPlayed++;

    // Reset player state
    for (const p of this.players) { p.hand = []; p.folded = false; p.allIn = false; p.bet = 0; p.totalBet = 0; }

    // Deal
    for (let i = 0; i < 2; i++) for (const p of this.players) p.hand.push(this.deck.pop()!);

    // Post blinds
    const sbIdx = (this.dealerIndex + 1) % this.players.length;
    const bbIdx = (this.dealerIndex + 2) % this.players.length;
    const sbPlayer = this.players[sbIdx];
    const bbPlayer = this.players[bbIdx];
    const sbAmt = Math.min(this.smallBlind, sbPlayer.chips);
    const bbAmt = Math.min(this.bigBlind, bbPlayer.chips);
    sbPlayer.chips -= sbAmt; sbPlayer.bet = sbAmt; sbPlayer.totalBet = sbAmt;
    bbPlayer.chips -= bbAmt; bbPlayer.bet = bbAmt; bbPlayer.totalBet = bbAmt;
    if (sbPlayer.chips === 0) sbPlayer.allIn = true;
    if (bbPlayer.chips === 0) bbPlayer.allIn = true;
    this.pot = sbAmt + bbAmt;

    // Set first to act (UTG = after BB)
    this.currentPlayerIndex = (bbIdx + 1) % this.players.length;
    this.waitingForPlayer = false;
    this.lastAction = '';

    // Check achievements
    this.tryAchievement('first_hand');
    const human = this.players.find(p => p.isHuman);
    if (human) {
      if (human.hand.length === 2 && human.hand[0].rank === 12 && human.hand[1].rank === 12) this.tryAchievement('pocket_aces');
      if (human.hand.length === 2 && human.hand[0].rank === 11 && human.hand[1].rank === 11) this.tryAchievement('pocket_kings');
      if (human.chips < 100) this.wasBelow100 = true;
    }

    // Tournament blind escalation
    if (this.mode === 'tournament') this.tourneyBlindsTimer = 0;

    playSound('deal');
  }

  getHighestBet(): number { return Math.max(...this.players.map(p => p.bet)); }

  getToCall(player: PokerPlayer): number { return Math.min(this.getHighestBet() - player.bet, player.chips); }

  getMinRaise(): number { return Math.max(this.bigBlind, this.getHighestBet() * 2); }

  activePlayers(): PokerPlayer[] { return this.players.filter(p => !p.folded && !p.allIn); }

  allBetsSettled(): boolean {
    const highest = this.getHighestBet();
    return this.activePlayers().every(p => p.bet === highest || p.chips === 0);
  }

  applyAction(player: PokerPlayer, action: PlayerAction, amount: number) {
    switch (action) {
      case 'fold': player.folded = true; if (player.isHuman) this.foldCount++; break;
      case 'check': break;
      case 'call': { const amt = Math.min(this.getHighestBet() - player.bet, player.chips); player.chips -= amt; player.bet += amt; player.totalBet += amt; this.pot += amt; if (player.chips === 0) player.allIn = true; break; }
      case 'raise': { const totalBet = player.bet + amount; const needed = Math.min(amount, player.chips); player.chips -= needed; player.bet += needed; player.totalBet += needed; this.pot += needed; if (player.chips === 0) player.allIn = true; break; }
      case 'allin': { const amt = player.chips; player.bet += amt; player.totalBet += amt; this.pot += amt; player.chips = 0; player.allIn = true; break; }
    }
    const human = this.players.find(p => p.isHuman);
    if (player.isHuman && action === 'check') this.playerCheckedThisRound = true;
    this.lastAction = player.name + ': ' + action.toUpperCase() + (action === 'raise' ? ' $' + amount : action === 'allin' ? ' ALL-IN' : '');

    if (action !== 'fold') playSound(action === 'check' ? 'check' : action === 'call' ? 'call' : action === 'raise' ? 'raise' : action === 'allin' ? 'allin' : 'chip');
    else playSound('fold');
  }

  advanceToNextPlayer() {
    const active = this.players.filter(p => !p.folded);
    // Only one player left
    if (active.length === 1) { this.resolveWinner(); return; }
    // All but one are all-in
    const canAct = active.filter(p => !p.allIn);
    if (canAct.length <= 1 && this.allBetsSettled()) { this.advanceBetRound(); return; }

    let next = (this.currentPlayerIndex + 1) % this.players.length;
    let safety = 0;
    while ((this.players[next].folded || this.players[next].allIn) && safety < this.players.length) { next = (next + 1) % this.players.length; safety++; }
    this.currentPlayerIndex = next;

    // Check if betting round is complete
    if (this.allBetsSettled() && safety < this.players.length) {
      // Everyone who can act has acted and bets are level
      const bbIdx = (this.dealerIndex + 2) % this.players.length;
      if (this.betRound === 'preflop') {
        // Preflop: round ends when action returns to BB and bets are even
        if (this.currentPlayerIndex === bbIdx || !canAct.some(p => p.id !== this.players[bbIdx].id && p.bet < this.getHighestBet())) {
          this.advanceBetRound(); return;
        }
      } else {
        // Postflop: round ends when action returns to first to act
        this.advanceBetRound(); return;
      }
    }

    this.waitingForPlayer = this.players[this.currentPlayerIndex].isHuman;
    this.actionTimer = 0;
  }

  advanceBetRound() {
    // Reset bets
    for (const p of this.players) p.bet = 0;
    const active = this.players.filter(p => !p.folded);
    if (active.length === 1) { this.resolveWinner(); return; }
    const canAct = active.filter(p => !p.allIn);

    switch (this.betRound) {
      case 'preflop':
        this.betRound = 'flop';
        this.community.push(this.deck.pop()!, this.deck.pop()!, this.deck.pop()!);
        playSound('community');
        break;
      case 'flop':
        this.betRound = 'turn';
        this.community.push(this.deck.pop()!);
        playSound('community');
        break;
      case 'turn':
        this.betRound = 'river';
        this.community.push(this.deck.pop()!);
        playSound('community');
        break;
      case 'river':
        this.betRound = 'showdown';
        this.showdownPhase = true;
        this.showdownTimer = 3;
        playSound('showdown');
        this.resolveWinner();
        return;
    }

    // If nobody can act, run out the board
    if (canAct.length === 0) { this.advanceBetRound(); return; }

    // First to act post-flop: first active after dealer
    let first = (this.dealerIndex + 1) % this.players.length;
    let safety = 0;
    while ((this.players[first].folded || this.players[first].allIn) && safety < this.players.length) { first = (first + 1) % this.players.length; safety++; }
    this.currentPlayerIndex = first;
    this.waitingForPlayer = this.players[first].isHuman;
    this.actionTimer = 0;
    this.playerCheckedThisRound = false;
  }

  resolveWinner() {
    const active = this.players.filter(p => !p.folded);
    const human = this.players.find(p => p.isHuman)!;
    let winners: PokerPlayer[] = [];
    let winHand: HandResult = { rank: -1, name: '', cards: [], kickers: [] };

    if (active.length === 1) {
      winners = [active[0]];
      winHand = { rank: -1, name: 'Last Standing', cards: [], kickers: [] };
    } else {
      // Evaluate hands
      let bestResult: HandResult = { rank: -1, name: '', cards: [], kickers: [] };
      for (const p of active) {
        const result = bestHand(p.hand, this.community);
        const cmp = compareHands(result, bestResult);
        if (cmp > 0) { bestResult = result; winners = [p]; winHand = result; }
        else if (cmp === 0) winners.push(p);
      }
    }

    // Distribute pot
    const share = Math.floor(this.pot / winners.length);
    for (const w of winners) w.chips += share;
    const remainder = this.pot - share * winners.length;
    if (remainder > 0 && winners.length > 0) winners[0].chips += remainder;

    // Check human outcomes
    const humanWon = winners.some(w => w.isHuman);
    if (humanWon) {
      this.totalWins++;
      this.winStreak++;
      if (this.winStreak > this.bestStreak) this.bestStreak = this.winStreak;
      this.addXP(20 + Math.floor(this.pot / 50));
      this.tryAchievement('first_win');
      if (this.pot > 500) this.tryAchievement('big_pot');
      if (this.wasBelow100 && human.chips > 100) this.tryAchievement('comeback');
      if (this.winStreak >= 3) this.tryAchievement('win_streak3');
      if (this.winStreak >= 5) this.tryAchievement('win_streak5');
      if (this.totalWins >= 10) this.tryAchievement('ten_wins');
      if (human.chips >= this.startingChips * 2) this.tryAchievement('double_up');
      if (human.chips >= this.startingChips * 3) this.tryAchievement('triple_up');
      if (human.chips >= 5000) this.tryAchievement('high_roller');
      if (human.chips >= 10000) this.tryAchievement('whale');
      if (winHand.rank === 0) this.tryAchievement('bluff_master');
      if (winHand.rank === 1) this.tryAchievement('pair_up');
      if (winHand.rank === 2) this.tryAchievement('two_pair');
      if (winHand.rank === 3) this.tryAchievement('trips');
      if (winHand.rank === 4) this.tryAchievement('straight');
      if (winHand.rank === 5) this.tryAchievement('flush');
      if (winHand.rank === 6) this.tryAchievement('full_house');
      if (winHand.rank === 7) this.tryAchievement('four_kind');
      if (winHand.rank === 8) this.tryAchievement('str_flush');
      if (winHand.rank === 9) this.tryAchievement('royal');
      if (active.length > 1 && winners.some(w => w.allIn && w.isHuman)) this.tryAchievement('allin_win');
      if (active.length === 1 && winners[0].isHuman && this.players.some(p => !p.isHuman && p.folded)) this.tryAchievement('allin_bluff');
      playSound('win');
    } else {
      this.winStreak = 0;
      playSound('lose');
    }

    // Check if human is chip leader
    if (human.chips >= Math.max(...this.players.map(p => p.chips))) this.tryAchievement('chip_lead');

    // Check for busted AIs
    const bustedAIs = this.players.filter(p => !p.isHuman && p.chips <= 0);
    if (bustedAIs.length > 0) this.tryAchievement('broke_ai');

    // Check session achievements
    if (this.handCount >= 20) this.tryAchievement('survivor');
    if (this.handCount >= 50) this.tryAchievement('marathon');
    if (this.foldCount >= 10) this.tryAchievement('fold_master');

    this.lastAction = winners.map(w => w.name).join(', ') + ' wins $' + this.pot + (winHand.name ? ' (' + winHand.name + ')' : '');
    this.pot = 0;
    this.showdownPhase = true;
    this.showdownTimer = 3;

    this.saveProgress();

    // Check game end conditions
    if (human.chips <= 0) { this.humanPlayerBusted = true; }
    if (this.mode === 'quick') { this.quickHandsLeft--; if (this.quickHandsLeft <= 0) { this.humanPlayerBusted = false; } }
  }

  startNextHand() {
    const human = this.players.find(p => p.isHuman);
    if (!human || human.chips <= 0) { this.state = 'gameover'; this.addToLeaderboard(); return; }
    if (this.mode === 'quick' && this.quickHandsLeft <= 0) { this.state = 'gameover'; this.addToLeaderboard(); return; }
    if (this.mode === 'tournament' && this.players.filter(p => p.chips > 0).length <= 1) {
      if (human.chips > 0) this.tryAchievement('tourney_win');
      this.state = 'gameover';
      this.addToLeaderboard();
      return;
    }
    // Advance dealer
    this.dealerIndex = (this.dealerIndex + 1) % this.players.length;
    let safety = 0;
    while (this.players[this.dealerIndex].chips <= 0 && safety < this.players.length) { this.dealerIndex = (this.dealerIndex + 1) % this.players.length; safety++; }
    this.initHand();
  }

  addToLeaderboard() {
    const human = this.players.find(p => p.isHuman);
    if (human) {
      this.leaderboard.push({ chips: human.chips, mode: this.mode, date: new Date().toLocaleDateString(), hands: this.handCount });
      this.leaderboard.sort((a, b) => b.chips - a.chips);
      this.leaderboard = this.leaderboard.slice(0, 20);
      this.saveProgress();
    }
  }

  startGame(mode: string) {
    this.mode = mode;
    this.handCount = 0;
    this.winStreak = 0;
    this.foldCount = 0;
    this.wasBelow100 = false;
    this.humanPlayerBusted = false;
    this.quickHandsLeft = 10;
    this.tourneyBlindsTimer = 0;

    // Mode achievements
    const modeAchMap: Record<string, string> = { cash: 'cash_mode', tournament: 'tourney_mode', headsup: 'headsup_mode', quick: 'quick_mode', daily: 'daily_mode', practice: 'practice_mode' };
    if (modeAchMap[mode]) this.tryAchievement(modeAchMap[mode]);

    // Set blinds by mode
    switch (mode) {
      case 'cash': this.smallBlind = 5; this.bigBlind = 10; this.startingChips = 1000; break;
      case 'tournament': this.smallBlind = 5; this.bigBlind = 10; this.startingChips = 1500; break;
      case 'headsup': this.smallBlind = 10; this.bigBlind = 20; this.startingChips = 1000; break;
      case 'quick': this.smallBlind = 10; this.bigBlind = 20; this.startingChips = 500; break;
      case 'daily': this.smallBlind = 5; this.bigBlind = 10; this.startingChips = 1000; break;
      case 'practice': this.smallBlind = 5; this.bigBlind = 10; this.startingChips = 2000; break;
    }

    // Create players
    const numAI = mode === 'headsup' ? 1 : 5;
    this.players = [];
    this.players.push({ id: 0, name: 'YOU', chips: this.startingChips, hand: [], folded: false, allIn: false, bet: 0, totalBet: 0, style: 'balanced', isHuman: true, seatIndex: 0 });
    const shuffledAI = [...AI_NAMES].sort(() => Math.random() - 0.5).slice(0, numAI);
    for (let i = 0; i < numAI; i++) {
      this.players.push({ id: i + 1, name: shuffledAI[i].name, chips: this.startingChips, hand: [], folded: false, allIn: false, bet: 0, totalBet: 0, style: shuffledAI[i].style, isHuman: false, seatIndex: i + 1 });
    }

    this.dealerIndex = 0;
    this.state = 'countdown';
    this.countdownVal = 3;
    this.countdownTimer = 1;
  }
}

// ===================== AUDIO =====================
let audioCtx: AudioContext | null = null;
let audioInited = false;

function initAudio() {
  if (audioInited) return;
  audioInited = true;
  audioCtx = new AudioContext();
}

function playSound(type: string) {
  if (!audioCtx || !game.sfxOn) return;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  const now = audioCtx.currentTime;
  gain.gain.setValueAtTime(0.15, now);

  switch (type) {
    case 'deal': osc.frequency.setValueAtTime(800, now); osc.frequency.exponentialRampToValueAtTime(400, now + 0.1); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15); osc.type = 'sine'; break;
    case 'chip': osc.frequency.setValueAtTime(2000, now); osc.frequency.exponentialRampToValueAtTime(1500, now + 0.05); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08); osc.type = 'triangle'; break;
    case 'fold': osc.frequency.setValueAtTime(300, now); osc.frequency.exponentialRampToValueAtTime(150, now + 0.15); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2); osc.type = 'sine'; break;
    case 'check': osc.frequency.setValueAtTime(600, now); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06); osc.type = 'square'; break;
    case 'call': osc.frequency.setValueAtTime(700, now); osc.frequency.exponentialRampToValueAtTime(900, now + 0.08); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12); osc.type = 'triangle'; break;
    case 'raise': osc.frequency.setValueAtTime(500, now); osc.frequency.exponentialRampToValueAtTime(1200, now + 0.12); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15); osc.type = 'sawtooth'; break;
    case 'allin': osc.frequency.setValueAtTime(400, now); osc.frequency.exponentialRampToValueAtTime(1600, now + 0.2); gain.gain.setValueAtTime(0.2, now); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3); osc.type = 'sawtooth'; break;
    case 'win': osc.frequency.setValueAtTime(523, now); osc.frequency.setValueAtTime(659, now + 0.1); osc.frequency.setValueAtTime(784, now + 0.2); osc.frequency.setValueAtTime(1047, now + 0.3); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5); osc.type = 'sine'; break;
    case 'lose': osc.frequency.setValueAtTime(400, now); osc.frequency.exponentialRampToValueAtTime(200, now + 0.3); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4); osc.type = 'sine'; break;
    case 'community': osc.frequency.setValueAtTime(1000, now); osc.frequency.exponentialRampToValueAtTime(600, now + 0.15); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2); osc.type = 'triangle'; break;
    case 'showdown': osc.frequency.setValueAtTime(300, now); osc.frequency.exponentialRampToValueAtTime(800, now + 0.15); osc.frequency.exponentialRampToValueAtTime(600, now + 0.3); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4); osc.type = 'triangle'; break;
    case 'click': osc.frequency.setValueAtTime(1200, now); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04); osc.type = 'square'; break;
    default: osc.frequency.setValueAtTime(440, now); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1); osc.type = 'sine';
  }
  osc.start(now);
  osc.stop(now + 0.5);
}

function playClick() { playSound('click'); }

// Ambient drone
let droneOsc: OscillatorNode | null = null;
function startDrone() {
  if (!audioCtx || !game.musicOn || droneOsc) return;
  droneOsc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  droneOsc.connect(gain);
  gain.connect(audioCtx.destination);
  droneOsc.type = 'sine';
  droneOsc.frequency.setValueAtTime(55, audioCtx.currentTime);
  gain.gain.setValueAtTime(0.03, audioCtx.currentTime);
  droneOsc.start();
}

function stopDrone() {
  if (droneOsc) { try { droneOsc.stop(); } catch {} droneOsc = null; }
}

// ===================== SCENE =====================
let worldRef: any = null;
let sceneRef: any = null;
const game = new GameManager();
const sceneMeshes: { decorations: Mesh[]; particles: Mesh[]; table: Group; seatMarkers: Mesh[]; dealerButton: Mesh; chipStacks: Group[]; } = {
  decorations: [], particles: [], table: new Group(), seatMarkers: [], dealerButton: new Mesh(), chipStacks: [],
};

function createHolodeck(scene: any) {
  const t = THEMES[game.theme];

  // Lighting
  scene.add(new AmbientLight(new Color(t.accent), 0.3));
  const dir = new DirectionalLight(new Color(t.accent), 0.5);
  dir.position.set(3, 8, 3);
  scene.add(dir);
  const pointLight = new PointLight(new Color(t.accent), 1, 15);
  pointLight.position.set(0, 4, 0);
  scene.add(pointLight);

  // Grid floor
  const grid = new GridHelper(30, 60, new Color(t.grid), new Color(t.grid));
  (grid.material as any).opacity = 0.15;
  (grid.material as any).transparent = true;
  scene.add(grid);

  // Ceiling grid
  const ceiling = new GridHelper(30, 60, new Color(t.grid), new Color(t.grid));
  ceiling.position.y = 5;
  (ceiling.material as any).opacity = 0.06;
  (ceiling.material as any).transparent = true;
  scene.add(ceiling);

  // Fog
  scene.fog = new Fog(new Color(t.fog), 5, 25);
  scene.background = new Color(t.bg);

  // Poker table (cylinder + torus rim)
  const tableGroup = new Group();
  const tableTop = new Mesh(new CylinderGeometry(2.2, 2.2, 0.08, 32), new MeshStandardMaterial({ color: new Color(t.felt), roughness: 0.9 }));
  tableTop.position.y = 0.85;
  tableGroup.add(tableTop);

  const rim = new Mesh(new TorusGeometry(2.2, 0.06, 8, 32), new MeshStandardMaterial({ color: new Color(t.accent), emissive: new Color(t.accent), emissiveIntensity: 0.3 }));
  rim.position.y = 0.89;
  rim.rotation.x = Math.PI / 2;
  tableGroup.add(rim);

  // Table leg
  const leg = new Mesh(new CylinderGeometry(0.15, 0.2, 0.85, 8), new MeshStandardMaterial({ color: new Color(t.wall) }));
  leg.position.y = 0.425;
  tableGroup.add(leg);

  scene.add(tableGroup);
  sceneMeshes.table = tableGroup;

  // Seat markers (6 positions around table)
  const seatPositions = [
    [0, 0.01, 3.2],   // Player seat (south)
    [-2.8, 0.01, 1.6], // Seat 1
    [-2.8, 0.01, -1.6], // Seat 2
    [0, 0.01, -3.2],   // Seat 3
    [2.8, 0.01, -1.6],  // Seat 4
    [2.8, 0.01, 1.6],   // Seat 5
  ];
  for (let i = 0; i < seatPositions.length; i++) {
    const marker = new Mesh(new TorusGeometry(0.35, 0.04, 8, 16), new MeshBasicMaterial({ color: new Color(i === 0 ? t.accent : t.grid), transparent: true, opacity: 0.3 }));
    marker.position.set(seatPositions[i][0], seatPositions[i][1], seatPositions[i][2]);
    marker.rotation.x = Math.PI / 2;
    scene.add(marker);
    sceneMeshes.seatMarkers.push(marker);
  }

  // Dealer button
  const btn = new Mesh(new CylinderGeometry(0.08, 0.08, 0.03, 16), new MeshBasicMaterial({ color: new Color('#ffffff') }));
  btn.position.set(0, 0.91, 0);
  scene.add(btn);
  sceneMeshes.dealerButton = btn;

  // Floating wireframe decorations
  for (let i = 0; i < 14; i++) {
    const geos = [new BoxGeometry(0.4, 0.4, 0.4), new SphereGeometry(0.25, 6, 4), new TorusGeometry(0.2, 0.05, 6, 8)];
    const geo = geos[i % 3];
    const edges = new LineSegments(new EdgesGeometry(geo), new LineBasicMaterial({ color: new Color(t.accent), transparent: true, opacity: 0.12 }));
    const angle = (i / 14) * Math.PI * 2;
    const radius = 6 + Math.random() * 4;
    edges.position.set(Math.cos(angle) * radius, 1.5 + Math.random() * 3, Math.sin(angle) * radius);
    edges.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
    scene.add(edges);
    sceneMeshes.decorations.push(edges as any);
  }

  // Ambient particles
  for (let i = 0; i < 40; i++) {
    const p = new Mesh(new SphereGeometry(0.02, 4, 4), new MeshBasicMaterial({ color: new Color(t.accent), transparent: true, opacity: 0.3, blending: AdditiveBlending }));
    p.position.set((Math.random() - 0.5) * 14, Math.random() * 5, (Math.random() - 0.5) * 14);
    scene.add(p);
    sceneMeshes.particles.push(p);
  }

  // Chip stacks per seat
  for (let i = 0; i < 6; i++) {
    const stack = new Group();
    for (let j = 0; j < 5; j++) {
      const chip = new Mesh(new CylinderGeometry(0.06, 0.06, 0.02, 12), new MeshBasicMaterial({ color: new Color(t.chip), transparent: true, opacity: 0.6 }));
      chip.position.y = j * 0.025;
      stack.add(chip);
    }
    const sp = seatPositions[i];
    const dirToCenter = new Vector3(-sp[0], 0, -sp[2]).normalize().multiplyScalar(0.8);
    stack.position.set(sp[0] + dirToCenter.x, 0.9, sp[2] + dirToCenter.z);
    scene.add(stack);
    sceneMeshes.chipStacks.push(stack);
  }
}

function updateDealerButton() {
  if (game.players.length === 0) return;
  const seatPositions = [[0, 0.91, 2.5], [-2.2, 0.91, 1.3], [-2.2, 0.91, -1.3], [0, 0.91, -2.5], [2.2, 0.91, -1.3], [2.2, 0.91, 1.3]];
  const dIdx = game.dealerIndex % seatPositions.length;
  const pos = seatPositions[dIdx];
  sceneMeshes.dealerButton.position.set(pos[0], pos[1], pos[2]);
}

function animateScene(dt: number) {
  const time = performance.now() * 0.001;
  for (let i = 0; i < sceneMeshes.decorations.length; i++) {
    const d = sceneMeshes.decorations[i];
    d.rotation.y += dt * 0.15;
    d.rotation.x += dt * 0.08;
    d.position.y += Math.sin(time + i) * dt * 0.05;
  }
  for (let i = 0; i < sceneMeshes.particles.length; i++) {
    const p = sceneMeshes.particles[i];
    p.position.y += dt * 0.1;
    if (p.position.y > 5) p.position.y = 0;
    (p.material as MeshBasicMaterial).opacity = 0.15 + Math.sin(time * 2 + i) * 0.1;
  }

  // Update chip stack visibility
  for (let i = 0; i < sceneMeshes.chipStacks.length; i++) {
    const stack = sceneMeshes.chipStacks[i];
    const player = game.players.find(p => p.seatIndex === i);
    stack.visible = !!player && player.chips > 0;
    if (player && stack.visible) {
      const numChips = Math.min(Math.ceil(player.chips / 200), 10);
      stack.children.forEach((c: any, j: number) => { c.visible = j < numChips; });
    }
  }
}


// ===================== ECS: UI SYSTEM =====================
export class PokerUISystem extends createSystem({
  title: { required: [PanelUI, PanelDocument], where: [eq(PanelUI, 'config', './ui/title.json')] },
  modeselect: { required: [PanelUI, PanelDocument], where: [eq(PanelUI, 'config', './ui/modeselect.json')] },
  hud: { required: [PanelUI, PanelDocument], where: [eq(PanelUI, 'config', './ui/hud.json')] },
  actions: { required: [PanelUI, PanelDocument], where: [eq(PanelUI, 'config', './ui/actions.json')] },
  pause: { required: [PanelUI, PanelDocument], where: [eq(PanelUI, 'config', './ui/pause.json')] },
  gameover: { required: [PanelUI, PanelDocument], where: [eq(PanelUI, 'config', './ui/gameover.json')] },
  leaderboard: { required: [PanelUI, PanelDocument], where: [eq(PanelUI, 'config', './ui/leaderboard.json')] },
  achlist: { required: [PanelUI, PanelDocument], where: [eq(PanelUI, 'config', './ui/achlist.json')] },
  settingsPanel: { required: [PanelUI, PanelDocument], where: [eq(PanelUI, 'config', './ui/settings.json')] },
  helpPanel: { required: [PanelUI, PanelDocument], where: [eq(PanelUI, 'config', './ui/help.json')] },
  statsPanel: { required: [PanelUI, PanelDocument], where: [eq(PanelUI, 'config', './ui/stats.json')] },
  toast: { required: [PanelUI, PanelDocument], where: [eq(PanelUI, 'config', './ui/toast.json')] },
  countdown: { required: [PanelUI, PanelDocument], where: [eq(PanelUI, 'config', './ui/countdown.json')] },
  cards: { required: [PanelUI, PanelDocument], where: [eq(PanelUI, 'config', './ui/cards.json')] },
  community: { required: [PanelUI, PanelDocument], where: [eq(PanelUI, 'config', './ui/community.json')] },
}) {
  panels: Record<string, { entity: any; doc: UIKitDocument }> = {};

  init() {
    const queryNames = ['title','modeselect','hud','actions','pause','gameover','leaderboard','achlist','settingsPanel','helpPanel','statsPanel','toast','countdown','cards','community'] as const;
    for (const q of queryNames) {
      (this.queries as any)[q].subscribe('qualify', (entity: any) => {
        const doc = PanelDocument.data.document[entity.index] as UIKitDocument;
        if (!doc) return;
        this.panels[q] = { entity, doc };
        this.wirePanel(q, doc);
      });
    }
  }

  wirePanel(name: string, doc: UIKitDocument) {
    const btn = (id: string, cb: () => void) => {
      const el = doc.getElementById(id) as UIKit.Text | undefined;
      el?.setProperties({ onClick: () => { initAudio(); playClick(); cb(); } });
    };

    switch (name) {
      case 'title':
        this.setText('title', 'level-display', 'Lv.' + game.level);
        btn('btn-play', () => { game.state = 'mode_select'; });
        btn('btn-scores', () => { game.state = 'leaderboard'; });
        btn('btn-achievements', () => { game.state = 'achievements'; });
        btn('btn-stats', () => { game.state = 'stats'; });
        btn('btn-settings', () => { game.state = 'settings'; });
        btn('btn-help', () => { game.state = 'help'; });
        break;
      case 'modeselect':
        for (let i = 0; i < MODES.length; i++) {
          const modeId = MODES[i].id;
          btn('btn-mode-' + i, () => { game.startGame(modeId); startDrone(); });
        }
        btn('btn-mode-back', () => { game.state = 'title'; });
        break;
      case 'actions':
        btn('btn-fold', () => { if (game.waitingForPlayer) { const p = game.players[game.currentPlayerIndex]; game.applyAction(p, 'fold', 0); game.waitingForPlayer = false; } });
        btn('btn-check', () => { if (game.waitingForPlayer) { const p = game.players[game.currentPlayerIndex]; if (game.getToCall(p) === 0) { game.applyAction(p, 'check', 0); game.waitingForPlayer = false; } } });
        btn('btn-call', () => { if (game.waitingForPlayer) { const p = game.players[game.currentPlayerIndex]; const tc = game.getToCall(p); if (tc > 0) { game.applyAction(p, 'call', tc); game.waitingForPlayer = false; } } });
        btn('btn-raise', () => { if (game.waitingForPlayer) { const p = game.players[game.currentPlayerIndex]; const mr = game.getMinRaise(); if (p.chips >= mr) { game.applyAction(p, 'raise', mr); game.waitingForPlayer = false; } } });
        btn('btn-allin', () => { if (game.waitingForPlayer) { const p = game.players[game.currentPlayerIndex]; game.applyAction(p, 'allin', p.chips); game.waitingForPlayer = false; } });
        break;
      case 'pause':
        btn('btn-resume', () => { game.state = 'playing'; });
        btn('btn-quit', () => { game.state = 'title'; stopDrone(); });
        break;
      case 'gameover':
        btn('btn-play-again', () => { game.state = 'mode_select'; });
        btn('btn-go-title', () => { game.state = 'title'; stopDrone(); });
        break;
      case 'leaderboard':
        btn('btn-lb-back', () => { game.state = 'title'; });
        break;
      case 'achlist':
        btn('btn-ach-back', () => { game.state = 'title'; });
        break;
      case 'settingsPanel':
        btn('btn-sfx-toggle', () => { game.sfxOn = !game.sfxOn; });
        btn('btn-music-toggle', () => { game.musicOn = !game.musicOn; if (!game.musicOn) stopDrone(); });
        const themeNames = Object.keys(THEMES);
        btn('btn-theme-next', () => { const idx = themeNames.indexOf(game.theme); game.theme = themeNames[(idx + 1) % themeNames.length]; game.saveProgress(); });
        btn('btn-settings-back', () => { game.state = 'title'; });
        break;
      case 'helpPanel':
        btn('btn-help-back', () => { game.state = 'title'; });
        break;
      case 'statsPanel':
        btn('btn-stats-back', () => { game.state = 'title'; });
        break;
    }
  }

  setText(panel: string, id: string, text: string) {
    const p = this.panels[panel];
    if (!p) return;
    const el = p.doc.getElementById(id) as UIKit.Text | undefined;
    el?.setProperties({ text });
  }

  update() {
    const s = game.state;
    // Panel visibility
    const vis: Record<string, boolean> = {
      title: s === 'title', modeselect: s === 'mode_select', hud: s === 'playing',
      actions: s === 'playing' && game.waitingForPlayer, pause: s === 'paused',
      gameover: s === 'gameover', leaderboard: s === 'leaderboard',
      achlist: s === 'achievements', settingsPanel: s === 'settings',
      helpPanel: s === 'help', statsPanel: s === 'stats',
      toast: game.toastTimer > 0, countdown: s === 'countdown',
      cards: s === 'playing' || s === 'paused', community: s === 'playing' || s === 'paused',
    };
    for (const [name, pd] of Object.entries(this.panels)) {
      if (pd && pd.doc && (pd.doc as any).root) {
        const show = vis[name] ?? false;
        (pd.doc as any).root.setProperties({ visibility: show ? 'visible' : 'hidden' });
      }
    }

    // Update HUD
    if (s === 'playing') {
      const human = game.players.find(p => p.isHuman);
      if (human) {
        this.setText('hud', 'chips', '$' + human.chips);
        this.setText('hud', 'pot', '$' + game.pot);
        this.setText('hud', 'round', game.betRound.toUpperCase());
        this.setText('hud', 'blinds', '$' + game.smallBlind + '/$' + game.bigBlind);
        this.setText('hud', 'hand-num', 'Hand #' + game.handCount);
        this.setText('hud', 'action-log', game.lastAction);
      }
      // Player cards
      if (human && human.hand.length === 2) {
        this.setText('cards', 'card1', cardStr(human.hand[0]));
        this.setText('cards', 'card2', cardStr(human.hand[1]));
        if (game.community.length >= 3) {
          const bh = bestHand(human.hand, game.community);
          this.setText('cards', 'hand-name', bh.name);
        } else {
          this.setText('cards', 'hand-name', '');
        }
      }
      // Community cards
      for (let i = 0; i < 5; i++) {
        this.setText('community', 'cc' + i, i < game.community.length ? cardStr(game.community[i]) : '--');
      }
      // Actions panel
      if (game.waitingForPlayer) {
        const p = game.players[game.currentPlayerIndex];
        const tc = game.getToCall(p);
        this.setText('actions', 'call-label', tc > 0 ? 'CALL $' + tc : 'CALL');
        this.setText('actions', 'raise-label', 'RAISE $' + game.getMinRaise());
        this.setText('actions', 'allin-label', 'ALL-IN $' + p.chips);
        const checkEl = this.panels.actions?.doc.getElementById('btn-check') as UIKit.Text | undefined;
        const callEl = this.panels.actions?.doc.getElementById('btn-call') as UIKit.Text | undefined;
        if (checkEl) checkEl.setProperties({ visibility: tc === 0 ? 'visible' : 'hidden' });
        if (callEl) callEl.setProperties({ visibility: tc > 0 ? 'visible' : 'hidden' });
      }
      // Opponents
      const opps = game.players.filter(p => !p.isHuman);
      for (let i = 0; i < 5; i++) {
        if (i < opps.length) {
          const o = opps[i];
          const status = o.folded ? 'FOLD' : o.allIn ? 'ALL-IN' : '$' + o.chips;
          const isActive = game.currentPlayerIndex === game.players.indexOf(o) && !game.waitingForPlayer;
          this.setText('hud', 'opp-' + i, o.name + ' ' + status + (isActive ? ' *' : ''));
        } else {
          this.setText('hud', 'opp-' + i, '');
        }
      }
    }
    if (s === 'countdown') this.setText('countdown', 'countdown-val', '' + game.countdownVal);
    if (game.toastTimer > 0) this.setText('toast', 'toast-msg', game.toastMsg);
    if (s === 'gameover') {
      const human = game.players.find(p => p.isHuman);
      this.setText('gameover', 'result-text', human && human.chips > 0 ? 'YOU WIN!' : 'BUSTED');
      this.setText('gameover', 'final-chips', 'Final Chips: $' + (human ? human.chips : 0));
      this.setText('gameover', 'hands-played', 'Hands Played: ' + game.handCount);
    }
    if (s === 'leaderboard') {
      for (let i = 0; i < 10; i++) {
        if (i < game.leaderboard.length) {
          const e = game.leaderboard[i];
          this.setText('leaderboard', 'lb-' + i, '#' + (i + 1) + ' $' + e.chips + ' (' + e.mode + ') ' + e.date);
        } else { this.setText('leaderboard', 'lb-' + i, ''); }
      }
    }
    if (s === 'achievements') {
      const unlocked = game.achievements.filter(a => a.unlocked).length;
      this.setText('achlist', 'ach-count', unlocked + '/' + game.achievements.length);
      for (let i = 0; i < 10; i++) {
        if (i < game.achievements.length) {
          const a = game.achievements[i];
          this.setText('achlist', 'ach-' + i, (a.unlocked ? '[*] ' : '[ ] ') + a.name + ' - ' + a.desc);
        }
      }
    }
    if (s === 'settings') {
      this.setText('settingsPanel', 'sfx-status', 'SFX: ' + (game.sfxOn ? 'ON' : 'OFF'));
      this.setText('settingsPanel', 'music-status', 'Music: ' + (game.musicOn ? 'ON' : 'OFF'));
      this.setText('settingsPanel', 'theme-name', 'Theme: ' + game.theme);
    }
    if (s === 'stats') {
      this.setText('statsPanel', 'stat-hands', 'Hands Played: ' + game.totalHandsPlayed);
      this.setText('statsPanel', 'stat-wins', 'Total Wins: ' + game.totalWins);
      this.setText('statsPanel', 'stat-streak', 'Best Streak: ' + game.bestStreak);
      this.setText('statsPanel', 'stat-level', 'Level: ' + game.level);
      this.setText('statsPanel', 'stat-xp', 'XP: ' + game.xp + '/' + (game.level * 100));
    }
  }
}

// ===================== ECS: GAME SYSTEM =====================
export class PokerGameSystem extends createSystem({}) {
  uiSystem: PokerUISystem | null = null;
  elapsed = 0;

  init() {}

  update(delta: number) {
    this.elapsed += delta;
    animateScene(delta);

    // Keyboard input
    try {
      const kb = (worldRef as any).input.keyboard;
      if (kb) {
        if (kb.getKeyPressed('Escape') || kb.getKeyPressed('KeyP')) {
          if (game.state === 'playing') game.state = 'paused';
          else if (game.state === 'paused') game.state = 'playing';
        }
        if (game.state === 'playing' && game.waitingForPlayer) {
          if (kb.getKeyPressed('KeyF')) { const p = game.players[game.currentPlayerIndex]; game.applyAction(p, 'fold', 0); game.waitingForPlayer = false; }
          if (kb.getKeyPressed('KeyC')) { const p = game.players[game.currentPlayerIndex]; const tc = game.getToCall(p); if (tc === 0) { game.applyAction(p, 'check', 0); game.waitingForPlayer = false; } else if (tc > 0) { game.applyAction(p, 'call', tc); game.waitingForPlayer = false; } }
          if (kb.getKeyPressed('KeyR')) { const p = game.players[game.currentPlayerIndex]; const mr = game.getMinRaise(); if (p.chips >= mr) { game.applyAction(p, 'raise', mr); game.waitingForPlayer = false; } }
          if (kb.getKeyPressed('KeyA')) { const p = game.players[game.currentPlayerIndex]; game.applyAction(p, 'allin', p.chips); game.waitingForPlayer = false; }
        }
      }
    } catch {}

    // XR controller input (B/Y for pause)
    try {
      const rightPad = (worldRef as any).input.xr.gamepads.right;
      if (rightPad) {
        if (rightPad.getButtonDown(InputComponent.B_Button)) {
          if (game.state === 'playing') game.state = 'paused';
          else if (game.state === 'paused') game.state = 'playing';
        }
      }
      const leftPad = (worldRef as any).input.xr.gamepads.left;
      if (leftPad) {
        if (leftPad.getButtonDown(InputComponent.Y_Button)) {
          if (game.state === 'playing') game.state = 'paused';
          else if (game.state === 'paused') game.state = 'playing';
        }
      }
    } catch {}

    // Countdown logic
    if (game.state === 'countdown') {
      game.countdownTimer -= delta;
      if (game.countdownTimer <= 0) {
        game.countdownVal--;
        if (game.countdownVal <= 0) { game.state = 'playing'; game.initHand(); }
        else game.countdownTimer = 1;
      }
      return;
    }

    // Toast timer
    if (game.toastTimer > 0) game.toastTimer -= delta;

    if (game.state !== 'playing') return;

    // Showdown delay
    if (game.showdownPhase) {
      game.showdownTimer -= delta;
      if (game.showdownTimer <= 0) { game.showdownPhase = false; game.startNextHand(); }
      return;
    }

    // Tournament blind escalation
    if (game.mode === 'tournament') {
      game.tourneyBlindsTimer += delta;
      if (game.tourneyBlindsTimer >= game.tourneyBlindsInterval) {
        game.tourneyBlindsTimer = 0;
        game.smallBlind = Math.floor(game.smallBlind * 1.5);
        game.bigBlind = game.smallBlind * 2;
        game.showToast('Blinds up! $' + game.smallBlind + '/$' + game.bigBlind);
      }
    }

    if (game.waitingForPlayer) return;

    // AI action with delay
    game.actionTimer += delta;
    if (game.actionTimer < game.aiActionDelay) return;
    game.actionTimer = 0;

    const current = game.players[game.currentPlayerIndex];
    if (!current) return;

    if (current.folded || current.allIn) { game.advanceToNextPlayer(); return; }
    if (current.isHuman) { game.waitingForPlayer = true; return; }

    const decision = aiDecide(current, game.community, game.pot, game.getToCall(current), game.getMinRaise(), game.bigBlind);
    game.applyAction(current, decision.action, decision.amount);
    game.advanceToNextPlayer();
    updateDealerButton();
  }
}

// ===================== MAIN INIT =====================
async function main() {
  const container = document.getElementById('app') as HTMLDivElement;
  const world = await World.create(container, {
    xr: { offer: 'once' },
    browserControls: true,
  } as any);

  worldRef = world;
  sceneRef = world.scene;

  createHolodeck(world.scene);

  const gameSystem = world.registerSystem(PokerGameSystem) as unknown as PokerGameSystem;
  const uiSystem = world.registerSystem(PokerUISystem) as unknown as PokerUISystem;
  gameSystem.uiSystem = uiSystem;

  // Panel configs
  const panelConfigs = [
    { config: './ui/title.json', type: 'world', pos: [0, 2.2, -3] },
    { config: './ui/modeselect.json', type: 'world', pos: [0, 2.2, -3] },
    { config: './ui/hud.json', type: 'follower', offset: [0, 0.2, -0.8] },
    { config: './ui/actions.json', type: 'screen' },
    { config: './ui/pause.json', type: 'world', pos: [0, 2.2, -3] },
    { config: './ui/gameover.json', type: 'world', pos: [0, 2.2, -3] },
    { config: './ui/leaderboard.json', type: 'world', pos: [0, 2.2, -3] },
    { config: './ui/achlist.json', type: 'world', pos: [0, 2.2, -3] },
    { config: './ui/settings.json', type: 'world', pos: [0, 2.2, -3] },
    { config: './ui/help.json', type: 'world', pos: [0, 2.2, -3] },
    { config: './ui/stats.json', type: 'world', pos: [0, 2.2, -3] },
    { config: './ui/toast.json', type: 'follower', offset: [0, -0.25, -0.8] },
    { config: './ui/countdown.json', type: 'follower', offset: [0, -0.1, -0.8] },
    { config: './ui/cards.json', type: 'follower', offset: [0, -0.35, -0.6] },
    { config: './ui/community.json', type: 'world', pos: [0, 1.5, -2] },
  ];

  panelConfigs.forEach(pc => {
    const entity = world.createEntity();
    entity.addComponent(PanelUI, { config: pc.config });
    if (pc.type === 'follower') {
      entity.addComponent(Follower, { target: world.player.head });
      const vec = entity.getVectorView(Follower, 'offsetPosition');
      const off = (pc as any).offset || [0, 0.2, -0.8];
      vec[0] = off[0]; vec[1] = off[1]; vec[2] = off[2];
    } else if (pc.type === 'screen') {
      entity.addComponent(ScreenSpace);
    } else if (pc.type === 'world' && pc.pos) {
      entity.object3D.position.set(pc.pos[0], pc.pos[1], pc.pos[2]);
    }
  });
}

main();
