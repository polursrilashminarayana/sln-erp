import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

// Public page opened from the link in a WhatsApp bill: #/f/<bill key>. No login needed.
export default function FeedbackPage({ billKey }: { billKey: string }) {
  const [info, setInfo] = useState<{ bill_no: string; bill_date: string; shop: string; done: boolean } | null | undefined>(undefined);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [state, setState] = useState<'' | 'sending' | 'thanks' | 'error'>('');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!/^[0-9a-f-]{36}$/i.test(billKey)) { setInfo(null); return; }
    supabase.rpc('feedback_bill', { p_key: billKey }).then(({ data, error }) => setInfo(error ? null : (data as typeof info) ?? null));
  }, [billKey]);

  async function send() {
    setState('sending');
    const { error } = await supabase.rpc('submit_feedback', { p_key: billKey, p_rating: rating, p_comment: comment });
    if (error) { setErr(error.message); setState('error'); } else setState('thanks');
  }

  return (
    <div className="center fb-page">
      <div className="card narrow">
        <img src={`${import.meta.env.BASE_URL}logo.png?v=2`} alt="" className="fb-logo" />
        <h2>{info?.shop ?? 'Sri Lashmi Narayana Silks & Readymades'}</h2>
        {info === undefined && <p className="muted">…</p>}
        {info === null && <p>This link has expired. Thank you for shopping with us! <br /><span className="ta">இந்த இணைப்பு காலாவதியானது. நன்றி!</span></p>}
        {info && (info.done || state === 'thanks') && (
          <p className="fb-thanks">🙏 Thank you for your feedback!<br /><span className="ta">உங்கள் கருத்துக்கு நன்றி!</span></p>
        )}
        {info && !info.done && state !== 'thanks' && (
          <>
            <p className="muted small">Bill {info.bill_no} · {info.bill_date.split('-').reverse().join('-')}</p>
            <p><b>How was your visit?</b><br /><span className="ta">உங்கள் அனுபவம் எப்படி இருந்தது?</span></p>
            <div className="stars" role="radiogroup" aria-label="Rating">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} role="radio" aria-checked={rating === n} aria-label={`${n} star`} className={n <= rating ? 'on' : ''} onClick={() => setRating(n)}>★</button>
              ))}
            </div>
            <textarea rows={3} maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)}
              placeholder="Anything we can do better? (optional) · ஏதேனும் கருத்து?" />
            <button className="btn primary" disabled={!rating || state === 'sending'} onClick={send}>Send · அனுப்பு</button>
            {state === 'error' && <p className="bad-text small">{err}</p>}
          </>
        )}
      </div>
    </div>
  );
}
