import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { CoinStamp, GiftPlace } from '../components/CardStamp';
import { cardLine, inr, shownStamps, type CardInfo } from '../lib/card';

const LOGO = `${import.meta.env.BASE_URL}logo.png?v=2`;

// Public page: the customer's loyalty card, #/card/<key>. No login needed.
export default function CardPage({ cardKey }: { cardKey: string }) {
  const [info, setInfo] = useState<CardInfo | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const load = () => {
    setFailed(false); setInfo(undefined);
    supabase.rpc('loyalty_card', { p_key: cardKey }).then(({ data, error }) => { if (error) setFailed(true); else setInfo((data as CardInfo) ?? null); });
  };
  useEffect(load, [cardKey]);

  const c = info?.card;
  const on = c ? shownStamps(c) : 0;
  const line = c && info ? cardLine(c, info.point_value_paise) : null;
  const canUse = !!info && info.points > 0 && info.points >= info.min_redeem;
  return (
    <main className="lc-page">
      <header className="lc-head">
        <img src={LOGO} alt="" />
        <div><h1>Sri Lashmi Narayana</h1><p>Silks &amp; Readymades · Polur</p></div>
      </header>

      {failed && <div className="lc-note"><p className="lc-ta">இணைய இணைப்பைச் சரிபார்க்கவும்</p><p>Could not open the card. Check your internet.</p><button className="btn primary" onClick={load}>Try again</button></div>}
      {!failed && info === undefined && <p className="lc-note">…</p>}
      {!failed && info === null && <div className="lc-note"><p className="lc-ta">இந்த கார்டு கிடைக்கவில்லை</p><p>This card link is not working. Please ask at the billing counter.</p></div>}

      {info && (
        <>
          <section className="lc-card">
            <div className="lc-top">
              <div><small>வணக்கம் · Hello</small><b>{info.name || 'Customer'}</b></div>
              {info.tier && <span className="lc-tier">{info.tier}</span>}
            </div>
            {c && line && (
              <>
                <div className="lc-stamps" role="img" aria-label={`${on} of ${c.visits} stamps`}>
                  {Array.from({ length: c.visits }, (_, i) => (
                    i < on ? <CoinStamp key={i} logo={LOGO} />
                      : i === c.visits - 1 ? <GiftPlace key={i} label={inr(c.reward_points * info.point_value_paise)} />
                        : <span key={i}>{i + 1}</span>
                  ))}
                </div>
                <p className="lc-line"><span className="lc-ta">{line.ta}</span><span>{line.en}</span></p>
              </>
            )}
          </section>

          <section className="lc-points">
            <div><strong>{info.points}</strong><span>புள்ளிகள் · Points</span></div>
            <div><strong>{inr(info.value_paise)}</strong><span>மதிப்பு · Worth</span></div>
          </section>
          <p className="lc-use">
            <span className="lc-ta">{canUse ? 'அடுத்த பில்லில் இதைப் பயன்படுத்தலாம்' : `${info.min_redeem} புள்ளிகள் சேர்ந்ததும் பயன்படுத்தலாம்`}</span>
            <span>{canUse ? 'You can use this on your next bill' : `Use them once you have ${info.min_redeem} points`}</span>
          </p>

          <section className="lc-how">
            <h2>எப்படி? · How it works</h2>
            <ul>
              <li><span className="lc-ta">பில் போடும்போது உங்கள் மொபைல் எண்ணைச் சொல்லுங்கள்</span><span>Tell us your mobile number at billing</span></li>
              {c && <li><span className="lc-ta">{inr(c.min_bill)} அல்லது அதற்கு மேல் வாங்கினால் ஒரு முத்திரை (ஒரு நாளுக்கு ஒன்று)</span><span>One stamp for a bill of {inr(c.min_bill)} or more (one per day)</span></li>}
              {info.points_per_100 > 0 && <li><span className="lc-ta">ஒவ்வொரு ₹100-க்கும் {info.points_per_100} புள்ளி</span><span>{info.points_per_100} {info.points_per_100 === 1 ? 'point' : 'points'} for every ₹100</span></li>}
            </ul>
          </section>
        </>
      )}
    </main>
  );
}
