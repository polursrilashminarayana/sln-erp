// The customer's loyalty card (0035_loyalty_card.sql): links, and what the card says.
export interface CardState { visits: number; reward_points: number; min_bill: number; stamps: number; due: boolean; just_won: boolean }
export interface CardInfo {
  name: string; points: number; value_paise: number; point_value_paise: number; min_redeem: number; points_per_100: number; tier: string; card: CardState | null;
}
export const cardUrl = (key: string) => `${location.origin}${location.pathname}#/card/${key}`;
export const inr = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** Stamps to draw: a card that was filled on the last visit stays full until the next one. */
export const shownStamps = (c: CardState) => (c.just_won ? c.visits : Math.min(Math.max(c.stamps, 0), c.visits));

export function cardLine(c: CardState, pointValuePaise: number): { ta: string; en: string } {
  const gift = inr(c.reward_points * pointValuePaise);
  if (c.just_won) return { ta: `வாழ்த்துகள்! ${gift} பரிசு உங்கள் கணக்கில் சேர்ந்தது`, en: `Card full! ${gift} added to your points` };
  const left = c.visits - shownStamps(c);
  return { ta: `இன்னும் ${left} முறை வாங்கினால் ${gift} பரிசு`, en: `${left} more ${left === 1 ? 'visit' : 'visits'} to get ${gift}` };
}
