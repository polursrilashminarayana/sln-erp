-- Google stopped giving gemini-2.5 models to new keys: use Gemini 3.5 Flash-Lite.
update public.setting set value = jsonb_set(value, '{model}', '"gemini-3.5-flash-lite"')
 where key = 'ai' and coalesce(value->>'model','') ~ '^(gemini-2|$)';
