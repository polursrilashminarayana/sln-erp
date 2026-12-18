// Staff attendance with the phone's fingerprint / face lock (WebAuthn passkeys).
// No login: every call must carry a fresh QR token from the counter screen.
// register: PIN once → the phone makes a key that only opens with the phone's fingerprint; we keep its public key.
// login:    the phone signs our challenge after the fingerprint; we check the signature, then record IN / OUT.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
} from 'npm:@simplewebauthn/server@13';
import { isoBase64URL } from 'npm:@simplewebauthn/server@13/helpers';

const ORIGINS = ['https://polursrilashminarayana.github.io', 'http://localhost:4173', 'http://localhost:5173'];
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
class Fail extends Error {}
// deno-lint-ignore no-explicit-any
type Any = any;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const origin = req.headers.get('Origin') ?? '';
    if (!ORIGINS.includes(origin)) throw new Fail('Open this from the shop QR');
    const rpID = new URL(origin).hostname;
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const b: Any = await req.json().catch(() => ({}));
    const rpc = async (fn: string, args: Any) => {
      const { data, error } = await db.rpc(fn, args);
      if (error) throw new Fail(error.message);
      return data;
    };

    if (!(await rpc('att_token_ok', { p_token: String(b.token ?? '') }))) throw new Fail('This QR has expired. Scan the QR on the counter screen again.');
    const { data: staff } = await db.from('staff').select('id,name,is_active').eq('id', b.staff).maybeSingle();
    if (!staff?.is_active) throw new Fail('Name not found');
    const { data: cfg } = await db.from('setting').select('value').eq('key', 'attendance_qr').single();
    if (cfg?.value?.finger_on === false) throw new Fail('Fingerprint attendance is switched off. Use your PIN.');

    const keep = async (purpose: string, challenge: string) => {
      await db.from('att_challenge').delete().eq('staff_id', staff.id).eq('purpose', purpose);
      await db.from('att_challenge').delete().lt('created_at', new Date(Date.now() - 3600e3).toISOString());
      await db.from('att_challenge').insert({ staff_id: staff.id, purpose, challenge });
    };
    const take = async (purpose: string) => {
      const { data } = await db.from('att_challenge').select('id,challenge,created_at').eq('staff_id', staff.id).eq('purpose', purpose)
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (!data || Date.now() - Date.parse(data.created_at) > 5 * 60e3) throw new Fail('Took too long. Try again.');
      await db.from('att_challenge').delete().eq('id', data.id);
      return data.challenge as string;
    };
    const { data: keys } = await db.from('staff_passkey').select('id,public_key,counter,transports').eq('staff_id', staff.id);

    switch (String(b.action)) {
      case 'reg_options': {
        if (!(await rpc('att_check_pin', { p_staff: staff.id, p_pin: String(b.pin ?? '') }))) throw new Fail('Wrong PIN');
        const opts = await generateRegistrationOptions({
          rpName: 'Sri Lashmi Narayana', rpID, userName: staff.name, userDisplayName: staff.name,
          userID: new TextEncoder().encode(staff.id), attestationType: 'none',
          excludeCredentials: (keys ?? []).map((k: Any) => ({ id: k.id, transports: k.transports ?? undefined })),
          authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
        });
        await keep('register', opts.challenge);
        return json({ options: opts });
      }
      case 'reg_verify': {
        const v = await verifyRegistrationResponse({ response: b.response, expectedChallenge: await take('register'),
          expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true });
        if (!v.verified || !v.registrationInfo) throw new Fail('Fingerprint was not saved. Try again.');
        const c = v.registrationInfo.credential;
        const { error } = await db.from('staff_passkey').insert({ id: c.id, staff_id: staff.id, public_key: isoBase64URL.fromBuffer(c.publicKey),
          counter: c.counter, transports: c.transports ?? null, device: String(b.device ?? '').slice(0, 80) || null });
        if (error) throw new Fail(error.message);
        return json({ ok: true, credential_id: c.id });
      }
      case 'auth_options': {
        if (!keys?.length) throw new Fail('No fingerprint saved for this name on any phone. Use your PIN, then "Use fingerprint".');
        const opts = await generateAuthenticationOptions({ rpID, userVerification: 'required',
          allowCredentials: keys.map((k: Any) => ({ id: k.id, transports: k.transports ?? undefined })) });
        await keep('login', opts.challenge);
        return json({ options: opts });
      }
      case 'auth_verify': {
        const k = (keys ?? []).find((x: Any) => x.id === b.response?.id);
        if (!k) throw new Fail('This phone is not set up for this name. Use your PIN.');
        const v = await verifyAuthenticationResponse({ response: b.response, expectedChallenge: await take('login'),
          expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
          credential: { id: k.id, publicKey: isoBase64URL.toBuffer(k.public_key), counter: Number(k.counter), transports: k.transports ?? undefined } });
        if (!v.verified) throw new Fail('Fingerprint not accepted. Use your PIN.');
        await db.from('staff_passkey').update({ counter: v.authenticationInfo.newCounter, last_used: new Date().toISOString() }).eq('id', k.id);
        const r = await rpc('att_record', { p_token: b.token, p_staff: staff.id, p_lat: b.lat ?? null, p_lng: b.lng ?? null, p_acc: b.acc ?? null, p_method: 'finger' });
        return json(r);
      }
      default: throw new Fail('Unknown action');
    }
  } catch (e) {
    return json({ error: e instanceof Fail ? e.message : `Error: ${(e as Error).message}` });
  }
});
