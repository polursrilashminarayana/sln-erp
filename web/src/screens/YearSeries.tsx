import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { formatDocNumber, inDate } from '../lib/format';

interface FY { id: string; label: string; start_date: string; end_date: string; is_current: boolean; books_locked_upto: string | null }
interface Series { id: string; doc_type: string; prefix: string; next_no: number; pad: number; counter: { code: string; name: string } | null }

export default function YearSeries() {
  const { t } = useSession();
  const [years, setYears] = useState<FY[]>([]);
  const [series, setSeries] = useState<Series[]>([]);
  const [msg, setMsg] = useState('');

  async function load() {
    const y = await supabase.from('financial_year').select('*').order('start_date', { ascending: false });
    setYears(y.data ?? []);
    const cur = (y.data ?? []).find((x) => x.is_current);
    if (cur) {
      const s = await supabase.from('number_series').select('id,doc_type,prefix,next_no,pad,counter(code,name)').eq('fy_id', cur.id);
      setSeries(((s.data ?? []) as unknown as Series[]).sort((a, b) =>
        (a.counter?.code ?? '').localeCompare(b.counter?.code ?? '') || a.doc_type.localeCompare(b.doc_type)));
    }
  }
  useEffect(() => { void load(); }, []);

  async function lockBooks(fy: FY, date: string) {
    const { error } = await supabase.from('financial_year').update({ books_locked_upto: date || null }).eq('id', fy.id);
    setMsg(error ? error.message : t('saved')); void load();
  }

  return (
    <section>
      <h1>{t('years')}</h1>
      <div className="card">
        <table>
          <thead><tr><th>{t('year')}</th><th>{t('from')}</th><th>{t('to')}</th><th>{t('current')}</th><th>{t('booksLocked')}</th></tr></thead>
          <tbody>
            {years.map((y) => (
              <tr key={y.id}>
                <td><b>{y.label}</b></td><td>{inDate(y.start_date)}</td><td>{inDate(y.end_date)}</td>
                <td>{y.is_current ? '✔' : ''}</td>
                <td><input type="date" min={y.start_date} max={y.end_date} defaultValue={y.books_locked_upto ?? ''}
                  onChange={(e) => lockBooks(y, e.target.value)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card">
        <table>
          <thead><tr><th>{t('counter')}</th><th>{t('docType')}</th><th>{t('nextNumber')}</th></tr></thead>
          <tbody>
            {series.map((s) => (
              <tr key={s.id}>
                <td>{s.counter?.name}</td>
                <td>{s.doc_type.replace('_', ' ')}</td>
                <td className="mono">{formatDocNumber(s.prefix, s.next_no, s.pad)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <span className="msg">{msg}</span>
    </section>
  );
}
